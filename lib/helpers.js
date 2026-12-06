'use strict';

function isSupportedFileName(name) {
  return /\.(csv|tsv)$/i.test(String(name || ''));
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function timestampedExportName(sourceName, format, date = new Date()) {
  const safeFormat = format === 'tsv' ? 'tsv' : 'csv';
  const base = String(sourceName || 'data')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim() || 'data';
  const stamp = [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate())
  ].join('') + '-' + [
    pad2(date.getHours()),
    pad2(date.getMinutes()),
    pad2(date.getSeconds())
  ].join('');
  return `${base}_${stamp}.${safeFormat}`;
}

module.exports = { isSupportedFileName, timestampedExportName };
