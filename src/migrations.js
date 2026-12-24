'use strict';
// Migrações versionadas do banco. Cada migração roda uma única vez e fica registrada em schema_migrations.
// Nunca altere uma migração já publicada: crie uma nova.
const fs = require('fs');
const path = require('path');
const { parseNumber, round2, normalizeAttendance, nowDb, pdfItemKeys, toIsoDate } = require('./util');

const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY AUTOINCREMENT,attendance TEXT UNIQUE NOT NULL,patient TEXT NOT NULL,insurer TEXT DEFAULT '',account_type TEXT DEFAULT '',admission_date TEXT DEFAULT '',discharge_date TEXT DEFAULT '',total_billed REAL DEFAULT 0,audit_status TEXT DEFAULT 'Aguardando auditoria',source TEXT DEFAULT 'manual',source_file TEXT DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS groups_catalog(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE NOT NULL,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS reference_items(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT DEFAULT '',name TEXT NOT NULL,group_id INTEGER,reference_value REAL DEFAULT 0,active INTEGER DEFAULT 1,FOREIGN KEY(group_id) REFERENCES groups_catalog(id));
CREATE TABLE IF NOT EXISTS account_items(id INTEGER PRIMARY KEY AUTOINCREMENT,account_id INTEGER NOT NULL,reference_item_id INTEGER,code TEXT DEFAULT '',description TEXT NOT NULL,group_id INTEGER,quantity REAL DEFAULT 1,billed_unit_value REAL DEFAULT 0,reference_unit_value REAL DEFAULT 0,billed_total_value REAL DEFAULT 0,usage_sector TEXT DEFAULT '',item_status TEXT DEFAULT 'Não auditado',source TEXT DEFAULT 'importado',created_at TEXT NOT NULL,FOREIGN KEY(account_id) REFERENCES accounts(id) ON DELETE CASCADE,FOREIGN KEY(reference_item_id) REFERENCES reference_items(id),FOREIGN KEY(group_id) REFERENCES groups_catalog(id));
CREATE TABLE IF NOT EXISTS nonconformities(id INTEGER PRIMARY KEY AUTOINCREMENT,account_id INTEGER NOT NULL,account_item_id INTEGER,group_id INTEGER,reference_item_id INTEGER,occurrence_type TEXT NOT NULL DEFAULT 'cobranca_existente',phase TEXT NOT NULL DEFAULT 'NC',status TEXT NOT NULL DEFAULT 'Aberta',reason TEXT NOT NULL,description TEXT NOT NULL,sector TEXT NOT NULL,professional TEXT DEFAULT '',quantity REAL DEFAULT 1,billed_value REAL DEFAULT 0,reference_value REAL DEFAULT 0,potential_value REAL DEFAULT 0,evidence_text TEXT DEFAULT '',evidence_file TEXT DEFAULT '',created_by TEXT DEFAULT 'Auditor',assigned_to TEXT DEFAULT '',sent_at TEXT DEFAULT '',due_at TEXT DEFAULT '',validation_due_at TEXT DEFAULT '',treatment_remaining_minutes REAL DEFAULT 0,clock_phase TEXT DEFAULT 'parado',resolved_at TEXT DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,FOREIGN KEY(account_id) REFERENCES accounts(id),FOREIGN KEY(account_item_id) REFERENCES account_items(id),FOREIGN KEY(group_id) REFERENCES groups_catalog(id),FOREIGN KEY(reference_item_id) REFERENCES reference_items(id));
CREATE TABLE IF NOT EXISTS treatments(id INTEGER PRIMARY KEY AUTOINCREMENT,nc_id INTEGER NOT NULL,response TEXT NOT NULL,attachment TEXT DEFAULT '',created_by TEXT DEFAULT 'Setor',created_at TEXT NOT NULL,FOREIGN KEY(nc_id) REFERENCES nonconformities(id));
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,sector TEXT DEFAULT '',nc_id INTEGER,message TEXT NOT NULL,is_read INTEGER DEFAULT 0,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_events(id INTEGER PRIMARY KEY AUTOINCREMENT,entity_type TEXT NOT NULL,entity_id INTEGER NOT NULL,action TEXT NOT NULL,details TEXT DEFAULT '',actor TEXT DEFAULT 'Usuário local',created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lookup_values(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,value TEXT NOT NULL,active INTEGER DEFAULT 1,UNIQUE(kind,value));`;

function addColumn(h, table, col, def) {
  if (!h.columns(table).includes(col)) h.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}

const ev = (h, action, details) =>
  h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('sistema',0,?,?,'Atualização',?)", action, details, nowDb());

const migrations = [
  {
    id: 1,
    name: 'Estrutura base da V1.0',
    up(h) {
      h.exec(BASE_SCHEMA);
      // Colunas que a V1.0 adicionava "na hora" — garantidas aqui para bancos antigos.
      addColumn(h, 'accounts', 'source_file', "TEXT DEFAULT ''");
      addColumn(h, 'account_items', 'usage_sector', "TEXT DEFAULT ''");
      addColumn(h, 'account_items', 'billed_total_value', 'REAL DEFAULT 0');
      addColumn(h, 'nonconformities', 'validation_due_at', "TEXT DEFAULT ''");
      addColumn(h, 'nonconformities', 'treatment_remaining_minutes', 'REAL DEFAULT 0');
      addColumn(h, 'nonconformities', 'clock_phase', "TEXT DEFAULT 'parado'");
    },
  },
  {
    id: 2,
    name: 'Campos da V1.1: Registro/Guia, pendências pós-auditoria, importação sem duplicidade',
    up(h) {
      addColumn(h, 'accounts', 'attendance_raw', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'guide_number', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'audited_at', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'released_at', "TEXT DEFAULT ''");
      addColumn(h, 'account_items', 'added_after_audit', 'INTEGER DEFAULT 0');
      addColumn(h, 'account_items', 'import_key', 'TEXT');
      addColumn(h, 'account_items', 'added_by', "TEXT DEFAULT ''");
      addColumn(h, 'nonconformities', 'after_audit', 'INTEGER DEFAULT 0');
      addColumn(h, 'nonconformities', 'responded_at', "TEXT DEFAULT ''");
      h.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_items_import_key ON account_items(account_id,import_key) WHERE import_key IS NOT NULL');
      h.exec('CREATE INDEX IF NOT EXISTS ix_items_account ON account_items(account_id)');
      h.exec('CREATE INDEX IF NOT EXISTS ix_nc_account ON nonconformities(account_id)');
      h.exec('CREATE INDEX IF NOT EXISTS ix_nc_status ON nonconformities(status)');
      // Total do item: preenche quando estava zerado (itens manuais/Excel da V1.0).
      h.run('UPDATE account_items SET billed_total_value=ROUND(quantity*billed_unit_value,2) WHERE (billed_total_value IS NULL OR billed_total_value=0) AND quantity*billed_unit_value<>0');
      // Data de resposta do setor, a partir do histórico de tratativas.
      h.run("UPDATE nonconformities SET responded_at=(SELECT MAX(created_at) FROM treatments t WHERE t.nc_id=nonconformities.id) WHERE EXISTS(SELECT 1 FROM treatments t WHERE t.nc_id=nonconformities.id)");
      // Fase do relógio coerente com a situação.
      h.run("UPDATE nonconformities SET clock_phase='encerrado' WHERE status IN ('Resolvida','Encerrada como glosa')");
      h.run("UPDATE nonconformities SET clock_phase='auditoria' WHERE status='Aguardando reauditoria'");
      h.run("UPDATE nonconformities SET clock_phase='setor' WHERE status IN ('Encaminhada','Em tratamento','Devolvida')");
    },
  },
  {
    id: 3,
    name: 'Correção de valores gravados com erro de conversão (V1.0)',
    up(h) {
      const fixes = [];
      // 1) Item SONDA FOLEY da conta 29966: digitado 690,00 e gravado 69.000,00.
      const sonda = h.all(`SELECT ai.id,ai.account_id,ai.quantity FROM account_items ai JOIN accounts a ON a.id=ai.account_id
        WHERE a.attendance IN ('29966','029966') AND ai.description='SONDA FOLEY 2 VIAS N 12 LATEX' AND ai.billed_unit_value=69000`);
      for (const s of sonda) {
        h.run('UPDATE account_items SET billed_unit_value=690,billed_total_value=ROUND(690*quantity,2) WHERE id=?', s.id);
        h.run('UPDATE accounts SET total_billed=(SELECT COALESCE(ROUND(SUM(billed_total_value),2),0) FROM account_items WHERE account_id=?) WHERE id=?', s.account_id, s.account_id);
        fixes.push(`Item #${s.id} (SONDA FOLEY 2 VIAS N 12 LATEX): R$ 69.000,00 → R$ 690,00; total da conta recalculado`);
      }
      // 2) Ocorrências cujo valor ficou 10x ou 100x maior que o do item vinculado (ponto decimal apagado).
      const ncs = h.all(`SELECT n.id,n.quantity,n.billed_value,n.reference_value,n.potential_value,ai.billed_unit_value u,ai.reference_unit_value r
        FROM nonconformities n JOIN account_items ai ON ai.id=n.account_item_id`);
      for (const n of ncs) {
        const q = Number(n.quantity) || 1;
        const expected = round2(n.u * q);
        const bad = Number(n.billed_value);
        if (!expected || bad === expected || !Number.isInteger(bad)) continue;
        const factor = [10, 100].find((f) => Math.abs(bad - expected * f) < 0.005);
        if (!factor) continue;
        const newPot = Math.abs(Number(n.potential_value) - bad) < 0.005 ? expected : Number(n.potential_value);
        const refExpected = round2(n.r * q);
        const newRef = Number(n.reference_value) && Math.abs(Number(n.reference_value) - refExpected * factor) < 0.005 ? refExpected : Number(n.reference_value);
        h.run('UPDATE nonconformities SET billed_value=?,potential_value=?,reference_value=? WHERE id=?', expected, newPot, newRef, n.id);
        fixes.push(`Ocorrência #${n.id}: valor faturado ${bad.toFixed(2)} → ${expected.toFixed(2)} (estava ${factor}x maior)`);
      }
      // 3) Item com ocorrência vinculada deve estar "Auditado com NC".
      const items = h.all("SELECT DISTINCT ai.id FROM account_items ai JOIN nonconformities n ON n.account_item_id=ai.id WHERE ai.item_status<>'Auditado com NC'");
      for (const i of items) {
        h.run("UPDATE account_items SET item_status='Auditado com NC' WHERE id=?", i.id);
        fixes.push(`Item #${i.id}: situação ajustada para "Auditado com NC" (possui ocorrência vinculada)`);
      }
      for (const f of fixes) ev(h, 'Correção de dados', f);
      return fixes;
    },
  },
  {
    id: 4,
    name: 'Atendimento pelo Registro (PDF) e sem zeros à esquerda',
    async up(h, ctx) {
      const fixes = [];
      for (const a of h.all('SELECT id,attendance,source,source_file,attendance_raw FROM accounts')) {
        let target = normalizeAttendance(a.attendance), raw = a.attendance_raw || a.attendance, guide = '';
        if (a.source === 'pdf' && a.source_file && ctx.parsePDF) {
          const file = path.join(ctx.uploadsDir, path.basename(a.source_file));
          if (fs.existsSync(file)) {
            try {
              const p = await ctx.parsePDF(fs.readFileSync(file).toString('base64'));
              if (p.metadata.attendance) { target = p.metadata.attendance; raw = p.metadata.attendance_raw; guide = p.metadata.guide_number; }
            } catch (e) { fixes.push(`Conta #${a.id}: não foi possível reler o PDF (${e.message}); atendimento mantido.`); }
          }
        }
        if (target !== a.attendance) {
          const clash = h.get('SELECT id FROM accounts WHERE attendance=? AND id<>?', target, a.id);
          if (clash) { fixes.push(`Conta #${a.id}: atendimento ${a.attendance} NÃO alterado para ${target} (já existe outra conta com esse número).`); continue; }
          h.run('UPDATE accounts SET attendance=?,attendance_raw=?,guide_number=CASE WHEN ?<>\'\' THEN ? ELSE guide_number END WHERE id=?', target, raw, guide, guide || a.attendance, a.id);
          fixes.push(`Conta #${a.id}: atendimento ${a.attendance} → ${target}${guide ? ` (Registro do PDF; Guia ${guide} guardada à parte)` : ''}`);
        } else if (!a.attendance_raw) {
          h.run('UPDATE accounts SET attendance_raw=? WHERE id=?', raw, a.id);
        }
      }
      for (const f of fixes) ev(h, 'Correção de dados', f);
      return fixes;
    },
  },
  {
    id: 5,
    name: 'V1.2: usuários, sessões, permissões e lixeira de contas',
    up(h) {
      h.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT UNIQUE NOT NULL,full_name TEXT NOT NULL,password_hash TEXT NOT NULL,profile TEXT NOT NULL,permissions TEXT NOT NULL DEFAULT '[]',sectors TEXT NOT NULL DEFAULT '[]',active INTEGER NOT NULL DEFAULT 1,must_change_password INTEGER NOT NULL DEFAULT 1,failed_attempts INTEGER NOT NULL DEFAULT 0,locked_until TEXT DEFAULT '',last_login_at TEXT DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,token_hash TEXT UNIQUE NOT NULL,user_id INTEGER NOT NULL,created_at TEXT NOT NULL,last_seen_at TEXT NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id));
        CREATE TABLE IF NOT EXISTS account_deletions(id INTEGER PRIMARY KEY AUTOINCREMENT,account_id INTEGER NOT NULL,attendance TEXT NOT NULL,patient TEXT NOT NULL,summary TEXT NOT NULL,reason TEXT NOT NULL,deleted_by TEXT NOT NULL,deleted_at TEXT NOT NULL,restored_by TEXT DEFAULT '',restored_at TEXT DEFAULT '',purged_by TEXT DEFAULT '',purged_at TEXT DEFAULT '');`);
      addColumn(h, 'accounts', 'deleted_at', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'deleted_by', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'delete_reason', "TEXT DEFAULT ''");
      h.exec('CREATE INDEX IF NOT EXISTS ix_accounts_deleted ON accounts(deleted_at)');
      h.exec('CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id)');
    },
  },
  {
    id: 6,
    name: 'V1.3: conta sempre aberta, sem liberação; atualização de conta por PDF; filtros salvos',
    up(h) {
      const fixes = [];
      h.exec("CREATE TABLE IF NOT EXISTS saved_filters(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,scope TEXT NOT NULL,name TEXT NOT NULL,query TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id))");
      addColumn(h, 'account_items', 'missing_in_last_pdf', 'INTEGER DEFAULT 0');
      addColumn(h, 'accounts', 'last_import_at', "TEXT DEFAULT ''");
      h.exec('CREATE INDEX IF NOT EXISTS ix_items_status ON account_items(item_status)');
      // Chave dos itens já importados por PDF, para reconhecer o mesmo lançamento numa nova exportação.
      for (const { id } of h.all("SELECT DISTINCT account_id id FROM account_items WHERE source='pdf' AND import_key IS NULL")) {
        const rows = h.all("SELECT ai.id,ai.code,ai.description,ai.quantity,ai.billed_unit_value,ai.usage_sector,g.name 'group' FROM account_items ai LEFT JOIN groups_catalog g ON g.id=ai.group_id WHERE ai.account_id=? AND ai.source='pdf' ORDER BY ai.id", id);
        const keys = pdfItemKeys(rows);
        rows.forEach((r, i) => h.run('UPDATE account_items SET import_key=? WHERE id=?', keys[i], r.id));
        h.run("UPDATE accounts SET last_import_at=created_at WHERE id=? AND last_import_at=''", id);
      }
      // Fim da liberação para faturamento e da regra de pós-auditoria.
      for (const a of h.all("SELECT id,attendance FROM accounts WHERE audit_status='Liberada para faturamento'")) {
        h.run("UPDATE accounts SET audit_status='Auditada' WHERE id=?", a.id);
        h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('account',?,?,?,'Atualização 1.3',?)", a.id, 'Marcação de liberação removida', 'A versão 1.3 não usa mais a liberação para faturamento; a data da liberação continua registrada.', nowDb());
        fixes.push(`Conta ${a.attendance}: marcação "Liberada para faturamento" removida (registro mantido no histórico)`);
      }
      h.run('UPDATE account_items SET added_after_audit=0 WHERE added_after_audit<>0');
      h.run('UPDATE nonconformities SET after_audit=0 WHERE after_audit<>0');
      for (const u of h.all('SELECT id,username,permissions FROM users')) {
        const p = JSON.parse(u.permissions || '[]');
        if (p.includes('accounts.release')) {
          h.run('UPDATE users SET permissions=? WHERE id=?', JSON.stringify(p.filter((k) => k !== 'accounts.release')), u.id);
          fixes.push(`Usuário ${u.username}: permissão "Liberar conta para faturamento" removida (não existe mais)`);
        }
      }
      for (const f of fixes) ev(h, 'Atualização 1.3', f);
      return fixes;
    },
  },
  {
    id: 7,
    name: 'V1.4: modalidade da conta, exclusão de NC com autorização, pendências assistenciais',
    up(h) {
      const fixes = [];
      addColumn(h, 'accounts', 'modality', "TEXT DEFAULT ''");
      // Datas da conta no formato AAAA-MM-DD (o PDF trazia DD/MM/AAAA), para permitir filtro por período.
      for (const a of h.all('SELECT id,admission_date,discharge_date FROM accounts')) {
        const ad = toIsoDate(a.admission_date) || a.admission_date, dd = toIsoDate(a.discharge_date) || a.discharge_date;
        if (ad !== a.admission_date || dd !== a.discharge_date) h.run('UPDATE accounts SET admission_date=?,discharge_date=? WHERE id=?', ad, dd, a.id);
      }
      h.exec(`CREATE TABLE IF NOT EXISTS deletion_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,target_id INTEGER NOT NULL,account_id INTEGER NOT NULL,summary TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL,requested_by TEXT NOT NULL,requested_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'Pendente',decided_by TEXT DEFAULT '',decided_at TEXT DEFAULT '',decision_note TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS deleted_records(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,original_id INTEGER NOT NULL,account_id INTEGER NOT NULL,attendance TEXT DEFAULT '',summary TEXT NOT NULL DEFAULT '',snapshot TEXT NOT NULL,reason TEXT NOT NULL,requested_by TEXT NOT NULL,approved_by TEXT NOT NULL,deleted_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS assist_types(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE NOT NULL,description TEXT DEFAULT '',default_sector TEXT DEFAULT '',active INTEGER DEFAULT 1,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS assist_pendencies(id INTEGER PRIMARY KEY AUTOINCREMENT,account_id INTEGER NOT NULL,account_item_id INTEGER,type_id INTEGER NOT NULL,sector TEXT NOT NULL,professional TEXT NOT NULL,severity TEXT DEFAULT '',description TEXT NOT NULL,record_location TEXT DEFAULT '',evidence_file TEXT DEFAULT '',status TEXT NOT NULL DEFAULT 'Aberta',created_by TEXT NOT NULL,sent_at TEXT DEFAULT '',due_at TEXT DEFAULT '',validation_due_at TEXT DEFAULT '',treatment_remaining_minutes REAL DEFAULT 0,clock_phase TEXT DEFAULT 'parado',responded_at TEXT DEFAULT '',resolved_at TEXT DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,FOREIGN KEY(account_id) REFERENCES accounts(id),FOREIGN KEY(type_id) REFERENCES assist_types(id));
        CREATE TABLE IF NOT EXISTS assist_treatments(id INTEGER PRIMARY KEY AUTOINCREMENT,pendency_id INTEGER NOT NULL,response TEXT NOT NULL,attachment TEXT DEFAULT '',created_by TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(pendency_id) REFERENCES assist_pendencies(id));
        CREATE INDEX IF NOT EXISTS ix_assist_account ON assist_pendencies(account_id);
        CREATE INDEX IF NOT EXISTS ix_assist_status ON assist_pendencies(status);
        CREATE INDEX IF NOT EXISTS ix_delreq_status ON deletion_requests(status);`);
      const t = nowDb();
      for (const [name, desc] of [
        ['Prescrição sem assinatura/carimbo', 'Prescrição médica sem assinatura ou carimbo do profissional'],
        ['Checagem ausente', 'Medicação, material ou procedimento sem checagem da enfermagem'],
        ['Evolução ausente', 'Falta de evolução médica, de enfermagem ou multiprofissional no período'],
        ['Sinais vitais incompletos', 'Registro de sinais vitais incompleto ou ausente'],
        ['Termo de consentimento ausente', 'Termo de consentimento não anexado ou sem assinatura'],
        ['Descrição cirúrgica ausente ou incompleta', 'Descrição cirúrgica não localizada ou com campos faltando'],
        ['Ficha de anestesia incompleta', 'Ficha de anestesia com campos obrigatórios em branco'],
        ['Rasura', 'Registro com rasura, sem ressalva ou identificação'],
      ]) h.run('INSERT OR IGNORE INTO assist_types(name,description,created_at) VALUES(?,?,?)', name, desc, t);
      // Novas permissões para os usuários existentes, conforme o perfil-modelo.
      const grant = { Administrador: ['ncs.delete', 'ncs.delete.approve', 'assist.audit', 'assist.respond'], Auditor: ['assist.audit'], Setor: ['assist.respond'], Gestor: ['ncs.delete.approve'] };
      for (const u of h.all('SELECT id,username,profile,permissions FROM users')) {
        const p = JSON.parse(u.permissions || '[]');
        const add = (p.includes('users.manage') ? grant.Administrador : grant[u.profile] || []).filter((k) => !p.includes(k));
        if (add.length) { h.run('UPDATE users SET permissions=? WHERE id=?', JSON.stringify([...p, ...add]), u.id); fixes.push(`Usuário ${u.username}: novas permissões ${add.join(', ')}`); }
      }
      for (const f of fixes) ev(h, 'Atualização 1.4', f);
      return fixes;
    },
  },
  {
    id: 8,
    name: 'V1.5: registro único de NC (gravidade e local no prontuário), áreas Assistência/Apoio, conversão das pendências assistenciais',
    up(h) {
      const fixes = [];
      addColumn(h, 'nonconformities', 'severity', "TEXT DEFAULT ''");
      addColumn(h, 'nonconformities', 'record_location', "TEXT DEFAULT ''");
      addColumn(h, 'lookup_values', 'area', "TEXT DEFAULT ''");
      // Setores usados nas NCs entram no cadastro; classificação inicial Assistência/Apoio (revisável).
      for (const { s } of h.all("SELECT DISTINCT sector s FROM nonconformities WHERE sector<>'' UNION SELECT DISTINCT sector FROM assist_pendencies WHERE sector<>''"))
        h.run("INSERT OR IGNORE INTO lookup_values(kind,value) VALUES('sector',?)", s);
      classifySectors(h);
      // Pendências assistenciais da 1.4 viram NCs, com tratativas e histórico.
      const map = { 'Aguardando validação': 'Aguardando reauditoria', 'Checada pela assistência': 'Resolvida', 'Não regularizada': 'Encerrada como glosa' };
      for (const p of h.all('SELECT p.*,t.name type_name FROM assist_pendencies p JOIN assist_types t ON t.id=p.type_id ORDER BY p.id')) {
        const it = p.account_item_id ? h.get('SELECT id,group_id FROM account_items WHERE id=?', p.account_item_id) : null;
        const status = map[p.status] || p.status;
        const r = h.run(`INSERT INTO nonconformities(account_id,account_item_id,group_id,occurrence_type,phase,status,reason,description,sector,professional,quantity,billed_value,reference_value,potential_value,evidence_text,evidence_file,created_by,sent_at,due_at,validation_due_at,treatment_remaining_minutes,clock_phase,resolved_at,responded_at,severity,record_location,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,1,0,0,0,'',?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          p.account_id, it?.id || null, it?.group_id || null, it ? 'cobranca_existente' : 'registro', status === 'Encerrada como glosa' ? 'GLOSA' : 'NC', status, p.type_name, p.description, p.sector, p.professional,
          p.evidence_file || '', p.created_by, p.sent_at, p.due_at, p.validation_due_at, p.treatment_remaining_minutes, p.clock_phase, p.resolved_at, p.responded_at, p.severity || '', p.record_location || '', p.created_at, p.updated_at);
        const ncId = Number(r.lastInsertRowid);
        for (const t of h.all('SELECT * FROM assist_treatments WHERE pendency_id=? ORDER BY id', p.id))
          h.run('INSERT INTO treatments(nc_id,response,attachment,created_by,created_at) VALUES(?,?,?,?,?)', ncId, t.response, t.attachment, t.created_by, t.created_at);
        if (it) h.run("UPDATE account_items SET item_status='Auditado com NC' WHERE id=?", it.id);
        h.run("UPDATE audit_events SET entity_type='nc',entity_id=? WHERE entity_type='assist' AND entity_id=?", ncId, p.id);
        h.run("UPDATE deletion_requests SET kind='nc',target_id=? WHERE kind='assist' AND target_id=?", ncId, p.id);
        h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('nc',?,?,?,'Atualização 1.5',?)", ncId, 'Convertida de pendência assistencial', `Pendência assistencial #${p.id} (${p.type_name}) passou a ser a NC #${ncId}; situação ${p.status} → ${status}`, nowDb());
        h.run('DELETE FROM assist_treatments WHERE pendency_id=?', p.id);
        h.run('DELETE FROM assist_pendencies WHERE id=?', p.id);
        fixes.push(`Pendência assistencial #${p.id} (${p.type_name}) convertida na NC #${ncId}`);
      }
      // Filtros salvos da seção assistencial passam a ser filtros de NC.
      for (const f of h.all("SELECT id,query FROM saved_filters WHERE scope='assist'")) {
        const q = JSON.parse(f.query || '{}'); delete q.type_id;
        h.run("UPDATE saved_filters SET scope='inbox',query=? WHERE id=?", JSON.stringify(q), f.id);
      }
      for (const u of h.all('SELECT id,username,permissions FROM users')) {
        const p = JSON.parse(u.permissions || '[]');
        const np = p.filter((k) => !['assist.audit', 'assist.respond'].includes(k));
        if (np.length !== p.length) h.run('UPDATE users SET permissions=? WHERE id=?', JSON.stringify(np), u.id);
      }
      fixes.push('Permissões assistenciais separadas removidas: a assistência responde as NCs com a permissão "Responder NCs dos seus setores"');
      for (const f of fixes) ev(h, 'Atualização 1.5', f);
      return fixes;
    },
  },
  {
    id: 9,
    name: 'V1.6: fluxo em 5 etapas, categoria do profissional, limite da justificativa configurável',
    up(h) {
      const fixes = [];
      addColumn(h, 'nonconformities', 'professional_category', "TEXT DEFAULT ''");
      for (const [k, v] of [['justification_value', '150'], ['justification_min_chars', '50']])
        h.run('INSERT OR IGNORE INTO app_settings(key,value) VALUES(?,?)', k, v);
      fixes.push('Regra de justificativa configurável: valor R$ 150,00 e mínimo de 50 caracteres (Administração › Configurações)');
      // Filtros salvos: NCs vão para as listas do fluxo; filtros de itens viram filtros da lista de contas quando houver equivalente.
      for (const f of h.all("SELECT id,name,scope,query FROM saved_filters WHERE scope IN ('ncs','inbox','items')")) {
        const q = JSON.parse(f.query || '{}');
        if (f.scope !== 'items') { h.run("UPDATE saved_filters SET scope='flow' WHERE id=?", f.id); continue; }
        const nq = Object.fromEntries(Object.entries(q).filter(([k]) => ['q', 'insurer', 'usage_sector'].includes(k)));
        if (Object.keys(nq).length) { h.run("UPDATE saved_filters SET scope='accounts',query=? WHERE id=?", JSON.stringify(nq), f.id); fixes.push(`Filtro "${f.name}" de itens passou para a lista de contas`); }
        else { h.run('DELETE FROM saved_filters WHERE id=?', f.id); fixes.push(`Filtro "${f.name}" de itens removido: sem equivalente na lista de contas`); }
      }
      for (const f of fixes) ev(h, 'Atualização 1.6', f);
      return fixes;
    },
  },
  {
    id: 10,
    name: 'V1.6.1: categoria "Outro" com descrição (Fisioterapia, Psicologia e Nutrição na lista)',
    up(h) {
      addColumn(h, 'nonconformities', 'professional_category_other', "TEXT DEFAULT ''");
      return ['Categorias do profissional: Enfermagem, Médico, Farmácia, Fisioterapia, Psicologia, Nutrição e Outro (com descrição)'];
    },
  },
  {
    id: 11,
    name: 'V1.7: Educação continuada, responsável e WhatsApp por setor, números de convênio',
    up(h) {
      addColumn(h, 'lookup_values', 'manager_name', "TEXT DEFAULT ''");
      addColumn(h, 'lookup_values', 'manager_phone', "TEXT DEFAULT ''");
      h.exec(`CREATE TABLE IF NOT EXISTS education_progress(
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, reading_id TEXT NOT NULL,
        best_score INTEGER NOT NULL DEFAULT 0, passed INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT DEFAULT '', updated_at TEXT NOT NULL, UNIQUE(user_id, reading_id))`);
      for (const k of ['conv_glosa_inicial', 'conv_glosa_final', 'conv_prazo_recebimento', 'conv_periodo'])
        h.run('INSERT OR IGNORE INTO app_settings(key,value) VALUES(?,?)', k, '');
      return ['Educação continuada: guia por perfil, 5 leituras com quiz e registro de leitura', 'Setores: campos de responsável e WhatsApp', 'Configurações: números de convênio para o quadro "No nosso hospital"'];
    },
  },
  {
    id: 12,
    name: 'v1.8: tipo de produto padronizado e importação por seleção',
    up(h) {
      addColumn(h, 'groups_catalog', 'product_type', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'import_types', "TEXT DEFAULT ''");
      addColumn(h, 'accounts', 'import_types_all', "TEXT DEFAULT ''");
      require('./util').typeGroups(h);
      const n = h.get('SELECT COUNT(*) n FROM groups_catalog').n;
      return [`${n} grupo(s) de conta receberam o tipo de produto padronizado`];
    },
  },
  {
    id: 13,
    name: 'v1.9: padronização de setores de uso e grupos; tipo Nutrição Clínica',
    up(h) {
      const { nowDb, productType } = require('./util');
      const { keyOf } = require('./catalog');
      addColumn(h, 'groups_catalog', 'reviewed', 'INTEGER DEFAULT 0');
      addColumn(h, 'account_items', 'usage_sector_raw', "TEXT DEFAULT ''");
      h.exec(`CREATE TABLE IF NOT EXISTS usage_sectors(id INTEGER PRIMARY KEY AUTOINCREMENT, raw_name TEXT NOT NULL, raw_key TEXT NOT NULL UNIQUE,
        standard_name TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
      h.exec(`CREATE TRIGGER IF NOT EXISTS trg_items_sector_raw AFTER INSERT ON account_items WHEN COALESCE(NEW.usage_sector_raw,'')='' AND COALESCE(NEW.usage_sector,'')<>''
        BEGIN UPDATE account_items SET usage_sector_raw=NEW.usage_sector WHERE id=NEW.id; END`);
      h.run("UPDATE account_items SET usage_sector_raw=usage_sector WHERE COALESCE(usage_sector_raw,'')='' AND COALESCE(usage_sector,'')<>''");
      // Grupos que caíram em "Outros" passam pelo de-para novo (Nutrição Clínica).
      let retyped = 0;
      for (const g of h.all("SELECT id,name FROM groups_catalog WHERE COALESCE(product_type,'') IN ('','Outros')")) {
        const t = productType(g.name);
        if (t !== 'Outros') { h.run('UPDATE groups_catalog SET product_type=? WHERE id=?', t, g.id); retyped++; }
      }
      h.run("UPDATE groups_catalog SET reviewed=1 WHERE COALESCE(product_type,'')<>'Outros'");
      const t = nowDb(); let n = 0;
      for (const r of h.all("SELECT DISTINCT TRIM(usage_sector) v FROM account_items WHERE source='pdf' AND COALESCE(usage_sector,'')<>''")) {
        n += h.run('INSERT OR IGNORE INTO usage_sectors(raw_name,raw_key,standard_name,reviewed,created_at,updated_at) VALUES(?,?,?,0,?,?)', r.v, keyOf(r.v), r.v, t, t).changes;
      }
      return [`${n} setor(es) de uso das contas importadas entraram no cadastro para revisão`, `${retyped} grupo(s) reclassificado(s) pelo de-para (Nutrição Clínica)`];
    },
  },
  {
    id: 14,
    name: 'v2.1: data do lançamento dos itens e auditoria por dia',
    up(h) {
      addColumn(h, 'account_items', 'item_date', "TEXT DEFAULT ''");
      addColumn(h, 'account_items', 'item_time', "TEXT DEFAULT ''");
      h.exec(`CREATE TABLE IF NOT EXISTS account_days(account_id INTEGER NOT NULL, day TEXT NOT NULL, audited_at TEXT NOT NULL, audited_by TEXT NOT NULL DEFAULT '',
        PRIMARY KEY(account_id, day))`);
      h.exec('CREATE INDEX IF NOT EXISTS idx_items_account_day ON account_items(account_id, item_date)');
      return ['Itens passam a guardar a data (e a hora, em materiais e medicamentos) do lançamento; contas já importadas recebem as datas na próxima reimportação do PDF'];
    },
  },
  {
    id: 15,
    name: 'v2.1.1: datas dos lançamentos nas contas já importadas',
    async up(h, ctx) {
      const { pdfItemKeys } = require('./util');
      const fixes = [];
      let items = 0, accounts = 0, noFile = 0, manual = 0;
      // Itens incluídos manualmente antes da 2.1: data = dia da inclusão (Brasília).
      for (const r of h.all("SELECT id,created_at FROM account_items WHERE source='manual' AND COALESCE(item_date,'')='' AND COALESCE(created_at,'')<>''")) {
        const d = new Date(Date.parse(String(r.created_at).replace(' ', 'T') + 'Z') - 3 * 3600000);
        if (!isNaN(d)) { h.run('UPDATE account_items SET item_date=? WHERE id=?', d.toISOString().slice(0, 10), r.id); manual++; }
      }
      // Itens vindos do PDF: relê o PDF guardado da conta e preenche data e hora pela identificação antiga do item.
      const accs = h.all("SELECT a.id,a.source_file FROM accounts a WHERE EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.source='pdf' AND COALESCE(i.item_date,'')='')");
      for (const a of accs) {
        const file = a.source_file && ctx.parsePDF ? path.join(ctx.uploadsDir, path.basename(a.source_file)) : '';
        if (!file || !fs.existsSync(file)) { noFile++; continue; }
        let p;
        try { p = await ctx.parsePDF(fs.readFileSync(file).toString('base64')); }
        catch (e) { fixes.push(`Conta #${a.id}: não foi possível reler o PDF guardado (${e.message}); itens seguem sem data.`); continue; }
        const legacy = pdfItemKeys(p.items, false), v2 = pdfItemKeys(p.items, true);
        let n = 0;
        p.items.forEach((it, k) => {
          if (!it.item_date) return;
          n += h.run("UPDATE account_items SET item_date=?,item_time=?,import_key=? WHERE account_id=? AND import_key=? AND COALESCE(item_date,'')=''", it.item_date, it.item_time || '', v2[k], a.id, legacy[k]).changes;
        });
        if (n) { items += n; accounts++; }
      }
      fixes.unshift(`Datas preenchidas: ${items} item(ns) em ${accounts} conta(s), relendo os PDFs guardados${manual ? `; ${manual} item(ns) manuais com a data da inclusão` : ''}${noFile ? `; ${noFile} conta(s) sem PDF guardado ficam sem data` : ''}. Itens que não estão no último PDF da conta seguem como "Sem data de lançamento".`);
      return fixes;
    },
  },
  {
    id: 16,
    name: 'v2.3: perfil Gestor passa a se chamar Gestão financeira',
    up(h) {
      const n = Number(h.run("UPDATE users SET profile='Gestão financeira' WHERE profile='Gestor'").changes || 0);
      return n ? [`Perfil renomeado: ${n} usuário(s) Gestor agora são Gestão financeira (permissões mantidas).`] : [];
    },
  },
  {
    id: 17,
    name: 'v2.4: memória por código de material ou medicamento',
    up(h) {
      h.exec("CREATE TABLE IF NOT EXISTS code_types(code TEXT PRIMARY KEY, product_type TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')");
      return [];
    },
  },
  {
    id: 18,
    name: 'v2.4.1: tipos Diárias e Taxas, Pacotes e OPME',
    up(h) {
      const msgs = [];
      const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const ren = Number(h.run("UPDATE groups_catalog SET product_type='Diárias e Taxas' WHERE product_type='Taxas'").changes || 0);
      h.run("UPDATE code_types SET product_type='Diárias e Taxas' WHERE product_type='Taxas'");
      if (ren) msgs.push(`Tipo "Taxas" renomeado para "Diárias e Taxas" em ${ren} grupo(s).`);
      let pac = 0, opme = 0;
      for (const g of h.all("SELECT id,name,product_type FROM groups_catalog")) {
        const n = norm(g.name);
        if (/pacote/.test(n) && g.product_type === 'Diárias e Taxas') { h.run("UPDATE groups_catalog SET product_type='Pacotes' WHERE id=?", g.id); pac++; }
        else if (/opme|ortese|protese/.test(n) && g.product_type === 'Materiais') { h.run("UPDATE groups_catalog SET product_type='OPME' WHERE id=?", g.id); opme++; }
      }
      if (pac) msgs.push(`${pac} grupo(s) de pacote passaram para o tipo Pacotes.`);
      if (opme) msgs.push(`${opme} grupo(s) de OPME passaram para o tipo OPME.`);
      return msgs;
    },
  },
  {
    id: 19,
    name: 'v2.5.0: feriados, painel gerencial, categorias por usuário e modo do prazo do setor',
    up(h) {
      const msgs = [];
      const { holidaysOfYear } = require('./util');
      h.exec(`CREATE TABLE IF NOT EXISTS holidays(day TEXT PRIMARY KEY, name TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'Nacional', active INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS weekly_inputs(period_from TEXT NOT NULL, period_to TEXT NOT NULL, altas INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', PRIMARY KEY(period_from, period_to));`);
      if (!h.columns('users').includes('categories')) h.exec("ALTER TABLE users ADD COLUMN categories TEXT NOT NULL DEFAULT '[]'");
      // Feriados já digitados em Configurações passam para o cadastro; depois entram os de 2026 a 2028.
      let moved = 0;
      const old = (h.get("SELECT value FROM app_settings WHERE key='holidays'")?.value || '').split(/[,;\n]/).map((x) => x.trim()).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
      for (const day of old) moved += Number(h.run("INSERT OR IGNORE INTO holidays(day,name,scope,active) VALUES(?,?,?,1)", day, 'Cadastrado em Configurações', 'Outro').changes || 0);
      let added = 0;
      for (const y of [2026, 2027, 2028]) for (const [day, name, scope, active] of holidaysOfYear(y)) added += Number(h.run('INSERT OR IGNORE INTO holidays(day,name,scope,active) VALUES(?,?,?,?)', day, name, scope, active).changes || 0);
      h.run("INSERT INTO app_settings(key,value) VALUES('holidays','') ON CONFLICT(key) DO UPDATE SET value=''");
      msgs.push(`Cadastro de feriados criado: ${added} feriados e pontos facultativos de 2026 a 2028 (nacionais, Maranhão e São Luís)${moved ? ` e ${moved} feriado(s) que já estavam em Configurações` : ''}. Carnaval e Corpus Christi entram desativados.`);
      // Prazo do setor: 24 horas de relógio, sem sábados, domingos e feriados. NCs já encaminhadas mantêm o prazo que já tinham.
      h.run("INSERT INTO app_settings(key,value) VALUES('sla_mode','relogio') ON CONFLICT(key) DO UPDATE SET value='relogio'");
      msgs.push('Prazo do setor passa a contar 24 horas de relógio, sem sábados, domingos e feriados (antes: horas dentro do expediente). NCs já encaminhadas mantêm o prazo gravado.');
      // Painel gerencial de NCs: administradores e gestão financeira.
      let g = 0;
      for (const u of h.all("SELECT id,permissions FROM users WHERE profile IN ('Administrador','Gestão financeira','Gestor')")) {
        const p = JSON.parse(u.permissions || '[]');
        if (!p.includes('mgmt.panel')) { p.push('mgmt.panel'); h.run('UPDATE users SET permissions=? WHERE id=?', JSON.stringify(p), u.id); g++; }
      }
      if (g) msgs.push(`Permissão "Painel gerencial de NCs" concedida a ${g} usuário(s) (administradores e gestão financeira).`);
      let g2 = 0;
      for (const u of h.all('SELECT id,permissions FROM users')) {
        const p = JSON.parse(u.permissions || '[]');
        if ((p.includes('analytics.view') || p.includes('ncs.respond')) && !p.includes('reports.nc')) { p.push('reports.nc'); h.run('UPDATE users SET permissions=? WHERE id=?', JSON.stringify(p), u.id); g2++; }
      }
      if (g2) msgs.push(`Permissão "Relatório mensal de NCs" concedida a ${g2} usuário(s) (quem já via indicadores ou respondia NCs).`);
      return msgs;
    },
  },
  {
    id: 20,
    name: 'v2.7.0: auditor ligado ao usuário, responsável pela importação, profissão e categorias que o usuário vê',
    up(h) {
      const msgs = [];
      const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      addColumn(h, 'users', 'profession', "TEXT NOT NULL DEFAULT ''");
      addColumn(h, 'users', 'view_categories', "TEXT NOT NULL DEFAULT '[]'");
      addColumn(h, 'nonconformities', 'created_by_id', 'INTEGER');
      addColumn(h, 'accounts', 'imported_by', "TEXT NOT NULL DEFAULT ''");
      addColumn(h, 'accounts', 'imported_by_id', 'INTEGER');
      addColumn(h, 'accounts', 'last_import_by', "TEXT NOT NULL DEFAULT ''");
      addColumn(h, 'accounts', 'last_import_by_id', 'INTEGER');
      const users = h.all('SELECT id,full_name,categories FROM users');
      const byName = new Map(users.map((u) => [norm(u.full_name), u.id]));
      // Profissão: quem coordena exatamente uma categoria de Enfermagem ou Médico passa a ter essa profissão.
      let prof = 0;
      for (const u of users) {
        let c = []; try { c = JSON.parse(u.categories || '[]'); } catch { c = []; }
        const v = c.includes('Enfermagem') ? 'Enfermagem' : c.includes('Médico') ? 'Médico' : '';
        if (v) { h.run('UPDATE users SET profession=? WHERE id=?', v, u.id); prof++; }
      }
      let linked = 0, loose = new Set();
      for (const r of h.all("SELECT DISTINCT created_by v FROM nonconformities WHERE created_by_id IS NULL AND created_by<>''")) {
        const id = byName.get(norm(r.v));
        if (id) linked += Number(h.run('UPDATE nonconformities SET created_by_id=? WHERE created_by_id IS NULL AND created_by=?', id, r.v).changes || 0);
        else loose.add(r.v);
      }
      // Responsável pela importação: lido do histórico da conta (importada / atualizada por PDF ou CSV).
      let imp = 0;
      const ev = h.all("SELECT entity_id,action,actor FROM audit_events WHERE entity_type='account' AND action IN ('Conta importada por PDF','Conta importada por CSV','Conta atualizada por novo PDF','Conta atualizada por CSV') ORDER BY id");
      const first = new Map(), last = new Map();
      for (const e of ev) {
        if (/importada/.test(e.action) && !first.has(e.entity_id)) first.set(e.entity_id, e.actor);
        last.set(e.entity_id, e.actor);
      }
      for (const [id, who] of last) {
        const f = first.get(id) || who;
        h.run('UPDATE accounts SET imported_by=?,imported_by_id=?,last_import_by=?,last_import_by_id=? WHERE id=?', f, byName.get(norm(f)) || null, who, byName.get(norm(who)) || null, id);
        imp++;
      }
      msgs.push(`NCs ligadas ao usuário que as registrou: ${linked}${loose.size ? `; ${loose.size} nome(s) de auditor sem cadastro correspondente (ligue em Administração › Nomes de auditor sem cadastro)` : ''}. Profissão preenchida para ${prof} usuário(s). Responsável pela importação lido do histórico de ${imp} conta(s).`);
      return msgs;
    },
  },
  {
    id: 21,
    name: 'v2.7.4: auditoria registrada por dia e setor de uso',
    up(h) {
      h.exec(`CREATE TABLE IF NOT EXISTS account_day_sectors(account_id INTEGER NOT NULL, day TEXT NOT NULL, sector TEXT NOT NULL, audited_at TEXT NOT NULL, audited_by TEXT NOT NULL DEFAULT '',
        PRIMARY KEY(account_id, day, sector))`);
      return ['A auditoria passa a poder ser registrada por dia e setor; os dias já auditados continuam como estão'];
    },
  },
];

/** Classificação inicial dos setores sem área: Apoio (farmácia, OPME, faturamento...) ou Assistência. */
function classifySectors(h) {
  if (!h.columns('lookup_values').includes('area')) return;
  const apoio = /FARMAC|OPME|FATURAMENT|ALMOXARIF|RECEP|AUDITORI/;
  for (const r of h.all("SELECT id,value FROM lookup_values WHERE kind='sector' AND (area IS NULL OR area='')")) {
    const plain = String(r.value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    h.run('UPDATE lookup_values SET area=? WHERE id=?', apoio.test(plain) ? 'Apoio' : 'Assistência', r.id);
  }
}

/** Aplica as migrações pendentes. Retorna { applied:[{id,name,fixes}], pending } */
async function migrate(h, ctx = {}) {
  h.exec('CREATE TABLE IF NOT EXISTS schema_migrations(id INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL)');
  const done = new Set(h.all('SELECT id FROM schema_migrations').map((r) => r.id));
  const pending = migrations.filter((m) => !done.has(m.id));
  if (pending.length && ctx.beforeMigrate) ctx.beforeMigrate(pending);
  const applied = [];
  for (const m of pending) {
    h.exec('BEGIN IMMEDIATE');
    try {
      const fixes = (await m.up(h, ctx)) || [];
      h.run('INSERT INTO schema_migrations(id,name,applied_at) VALUES(?,?,?)', m.id, m.name, nowDb());
      h.exec('COMMIT');
      applied.push({ id: m.id, name: m.name, fixes });
    } catch (e) {
      try { h.exec('ROLLBACK'); } catch (_) {}
      throw new Error(`Falha na migração ${m.id} (${m.name}): ${e.message}`);
    }
  }
  return { applied, pendingCount: pending.length };
}

const pendingMigrations = (h) => {
  try {
    const done = new Set(h.all('SELECT id FROM schema_migrations').map((r) => r.id));
    return migrations.filter((m) => !done.has(m.id));
  } catch (_) { return migrations; }
};

module.exports = { migrate, migrations, pendingMigrations, parseNumber, classifySectors };
