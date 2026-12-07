'use strict';
// Backup automático do banco (cópia consistente via VACUUM INTO), mantendo as cópias mais recentes.
const fs = require('fs');
const path = require('path');

const stamp = () => {
  const d = new Date(Date.now() - 3 * 3600000); // horário de Brasília no nome do arquivo
  return d.toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
};

function backupDb(h, backupsDir, { label = '', keep = 30 } = {}) {
  fs.mkdirSync(backupsDir, { recursive: true });
  const name = `audit_med_${stamp()}${label ? '_' + label : ''}.db`;
  const target = path.join(backupsDir, name);
  if (fs.existsSync(target)) fs.unlinkSync(target);
  h.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const files = fs.readdirSync(backupsDir).filter((f) => /^audit_med_.*\.db$/.test(f)).sort();
  // Cópias "antes de atualização" são preservadas; a rotação vale para as automáticas.
  const auto = files.filter((f) => !f.includes('_antes-atualizacao'));
  for (const f of auto.slice(0, Math.max(0, auto.length - keep))) {
    try { fs.unlinkSync(path.join(backupsDir, f)); } catch (_) {}
  }
  return target;
}

module.exports = { backupDb };
