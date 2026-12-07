# AUDIT MED 2.0 — instalação no servidor (Ubuntu Server 24.04)

Sistema web de auditoria de contas hospitalares (pré-faturamento) do Hospital Natus Lumine.
Este documento é o roteiro da TI para instalar o AUDIT MED na VM da intranet.

## Visão geral

| Item | Definição |
|---|---|
| Sistema operacional | Ubuntu Server 24.04 LTS (64 bits) |
| Runtime | Node.js 24 LTS + npm (sem compilação de front-end: não há etapa de `build`) |
| Processo | um único processo Node (`npm start`), serviço systemd `audit-med`, usuário sem privilégios `audit-med` |
| Escuta | `127.0.0.1:3000` (variável `PORT`); só o Nginx da própria VM acessa |
| HTTPS | Nginx na mesma VM, TLS 1.2/1.3, redirecionamento 80→443, certificado da CA interna do AD |
| Banco de dados | **SQLite local** (arquivo em `/var/lib/audit-med/data/audit_med.db`), com backup automático a cada início |
| Anexos | `/var/lib/audit-med/uploads` (PDFs de conta e evidências; só abrem com login) |
| Backups automáticos | `/var/lib/audit-med/backups` (os 30 mais recentes) |
| Monitoramento | `GET /health` → 200 `{"status":"ok","version":"2.0.0"}` |
| Logs | stdout/stderr → journald (`journalctl -u audit-med`) |
| Internet | não é usada pelo servidor. Fontes, ícones e bibliotecas estão no pacote. O botão "Enviar no WhatsApp" abre o WhatsApp do computador de quem clica e só funciona nas estações com internet. |
| Autenticação | usuários e perfis do próprio sistema (Administrador, Auditor, Setor, Gestor). Integração com o Active Directory (LDAPS) fica para uma versão seguinte. |

Estrutura de pastas no servidor:

```
/opt/audit-med/            código (dono root, grupo audit-med, somente leitura para o serviço)
  .env                     configuração (640, root:audit-med)
/var/lib/audit-med/        dados (dono audit-med)
  data/audit_med.db        banco SQLite
  uploads/                 anexos
  backups/                 backups automáticos do banco
```

## 1. Node.js 24 LTS

Com acesso da VM ao repositório da NodeSource:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v    # v24.x
```

Sem acesso à internet na VM: baixe o `node-v24.x-linux-x64.tar.xz` em outra máquina (nodejs.org), copie para a VM e extraia em `/usr/local`:

```bash
sudo tar -xJf node-v24.*-linux-x64.tar.xz -C /usr/local --strip-components=1
node -v
```

Se o Node ficar em `/usr/local/bin`, ajuste `ExecStart=/usr/local/bin/npm start` no arquivo do serviço (passo 7).

Fuso horário (só para os logs; o sistema calcula prazos no horário de Brasília por conta própria):

```bash
sudo timedatectl set-timezone America/Sao_Paulo
```

## 2. Usuário e pastas

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin audit-med
sudo mkdir -p /opt/audit-med /var/lib/audit-med/{data,uploads,backups}
sudo chown -R audit-med:audit-med /var/lib/audit-med
sudo chmod 750 /var/lib/audit-med
```

## 3. Código

Copie o pacote `AUDIT_MED_2.0_servidor.zip` para a VM (WinSCP/scp) e extraia:

```bash
cd /tmp && unzip AUDIT_MED_2.0_servidor.zip
sudo cp -a /tmp/AUDIT_MED_2.0_servidor/. /opt/audit-med/
sudo chown -R root:audit-med /opt/audit-med && sudo chmod -R o-rwx /opt/audit-med
```

## 4. Dependências

Com acesso da VM ao registro do npm:

```bash
cd /opt/audit-med
sudo npm ci --omit=dev --omit=optional --no-audit --no-fund
sudo chown -R root:audit-med node_modules
```

Sem acesso ao registro do npm: extraia o pacote `AUDIT_MED_2.0_dependencias.zip` (contém a pasta `node_modules`, só JavaScript, sem compilação) dentro de `/opt/audit-med`.

## 5. Configuração (.env)

```bash
cd /opt/audit-med
sudo cp .env.example .env
sudo nano .env            # ajuste APP_URL para o nome registrado no DNS do AD
sudo chown root:audit-med .env && sudo chmod 640 .env
```

| Variável | Exemplo | Para que serve |
|---|---|---|
| `APP_URL` | `https://auditmed.dominio.local` | URL interna de acesso. Com `https://`, o cookie de sessão fica `Secure`. |
| `PORT` | `3000` | porta do Node (o Nginx encaminha para ela) |
| `HOST` | `127.0.0.1` | manter assim: o Node não fica exposto na rede |
| `DB_PATH` | `/var/lib/audit-med/data/audit_med.db` | arquivo do banco SQLite |
| `UPLOADS_DIR` | `/var/lib/audit-med/uploads` | anexos |
| `BACKUPS_DIR` | `/var/lib/audit-med/backups` | backups automáticos |
| `COOKIE_SECURE` | (vazio) | opcional: `true`/`false` força o atributo `Secure` do cookie |

Não há chave de sessão nem senha de banco: cada sessão é um token aleatório gravado no próprio banco, e o SQLite é um arquivo local. Tempo de sessão sem uso, horário de trabalho e prazos ficam em **Administração › Configurações**, dentro do sistema.

## 6. Dados atuais (banco e anexos do computador Windows)

O teste começa com os dados que já estão em uso no `C:\audit_med`.

No computador Windows:

1. Feche o AUDIT MED (Ctrl+C na janela do servidor e confirme com S). Não use o sistema no Windows depois da cópia, para os dados não ficarem diferentes entre os dois.
2. Copie juntos os arquivos `C:\audit_med\data\audit_med.db` e, se existirem, `audit_med.db-wal` e `audit_med.db-shm`.
3. Copie a pasta inteira `C:\audit_med\uploads`.
4. Envie para a VM (ex.: WinSCP para `/tmp/audit_med_dados/`).

Na VM:

```bash
sudo cp /tmp/audit_med_dados/audit_med.db* /var/lib/audit-med/data/
sudo cp -a /tmp/audit_med_dados/uploads/. /var/lib/audit-med/uploads/
sudo chown -R audit-med:audit-med /var/lib/audit-med
sudo rm -rf /tmp/audit_med_dados        # os arquivos têm dados de pacientes
```

Para começar com o banco vazio, pule este passo: no primeiro acesso, o sistema pede para criar o usuário Administrador.

## 7. Banco e serviço

Prepare o banco (cria ou atualiza; faz backup antes):

```bash
cd /opt/audit-med
sudo -u audit-med npm run migrate
```

Instale e inicie o serviço:

```bash
sudo cp /opt/audit-med/deploy/audit-med.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now audit-med
systemctl status audit-med
curl -s http://127.0.0.1:3000/health      # {"status":"ok","version":"2.0.0"}
```

## 8. Nginx e certificado

```bash
sudo apt-get install -y nginx
sudo mkdir -p /etc/ssl/audit-med
# copie o certificado (com a cadeia da CA interna) e a chave:
#   /etc/ssl/audit-med/auditmed.crt   e   /etc/ssl/audit-med/auditmed.key
sudo chmod 600 /etc/ssl/audit-med/auditmed.key
sudo cp /opt/audit-med/deploy/nginx-audit-med.conf /etc/nginx/sites-available/audit-med
sudo nano /etc/nginx/sites-available/audit-med      # troque auditmed.dominio.local
sudo ln -s /etc/nginx/sites-available/audit-med /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

O arquivo já traz TLS 1.2/1.3, redirecionamento 80→443, cabeçalhos `X-Forwarded-*`, HSTS e o limite de 35 MB para os PDFs de conta.

Firewall (se o UFW estiver ativo):

```bash
sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
```

A porta 3000 não deve ser liberada.

## 9. Conferência

1. `curl -k https://auditmed.dominio.local/health` responde 200.
2. No navegador de uma estação da rede, abra a `APP_URL`, aperte **Ctrl+F5** e entre com um usuário existente.
3. Abra uma conta com anexo e confirme que o PDF abre (anexos só com login).
4. Importe um PDF de conta de teste e confira a tela "O que importar desta conta".

## Operação

| Ação | Comando |
|---|---|
| Ver logs | `journalctl -u audit-med -f` |
| Reiniciar | `sudo systemctl restart audit-med` |
| Situação | `systemctl status audit-med` e `curl -s http://127.0.0.1:3000/health` |
| Testes automáticos | `cd /opt/audit-med && sudo -u audit-med npm test` (usa bancos temporários; não toca nos dados) |

## Backup e restauração

- A cada início, o sistema copia o banco para `BACKUPS_DIR` (mantém os 30 mais recentes). Antes de toda atualização do banco, o backup fica marcado "antes-atualizacao".
- **Recomendado à TI:** incluir `/var/lib/audit-med` na rotina de backup da VM (snapshot ou cópia diária), porque os anexos não entram no backup automático do banco.
- Restaurar o banco:

```bash
sudo systemctl stop audit-med
sudo -u audit-med cp /var/lib/audit-med/backups/<arquivo>.db /var/lib/audit-med/data/audit_med.db
sudo rm -f /var/lib/audit-med/data/audit_med.db-wal /var/lib/audit-med/data/audit_med.db-shm
sudo systemctl start audit-med
```

## Atualização de versão

1. Copie o pacote novo para a VM e extraia em `/tmp`.
2. Execute `sudo /tmp/<pasta-do-pacote>/deploy/atualizar.sh`.

O script para o serviço, guarda uma cópia do código atual em `/opt/audit-med_backup_<data>`, copia o código novo preservando o `.env`, instala as dependências, atualiza o banco (com backup antes), inicia o serviço e confere o `/health`. Banco, anexos e backups em `/var/lib/audit-med` não são tocados. Depois, os usuários apertam Ctrl+F5.

## Segurança (resumo para a validação da TI)

- O Node escuta só em `127.0.0.1`; o acesso é pelo Nginx com HTTPS.
- `trust proxy` habilitado; cookie de sessão `HttpOnly`, `SameSite=Strict` e `Secure` com `APP_URL` em https.
- Sessão encerra após o tempo sem uso configurado (padrão 60 min); bloqueio após 5 senhas erradas; troca obrigatória de senha provisória.
- Alterações exigem cabeçalho próprio do sistema (proteção contra requisição forjada por outro site).
- Cabeçalhos: `Content-Security-Policy` restrita à própria origem, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`. HSTS no Nginx.
- Permissões por usuário; usuários de setor não veem valores nem NCs de outros setores.
- Serviço systemd com `NoNewPrivileges`, `ProtectSystem=strict` e escrita só em `/var/lib/audit-med`.
- O sistema não chama serviços de internet.
