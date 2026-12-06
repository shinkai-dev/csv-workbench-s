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

function escapeGlob(value) {
  return String(value || '').replace(/[\\[\]{}*?]/g, (match) => '[' + match + ']');
}

function fileNameFromPath(uriPath) {
  const parts = String(uriPath || '').split('/');
  return parts[parts.length - 1] || '';
}

const LARGE_FILE_BYTES = 50 * 1024 * 1024;

function isLargeFile(size) {
  return Number(size) > LARGE_FILE_BYTES;
}

function normalizeUriForCompare(uriString, platform = process.platform) {
  const value = String(uriString || '');
  return platform === 'win32' || platform === 'darwin' ? value.toLowerCase() : value;
}

function sameFileIdentity(a, b) {
  return Boolean(a && b && a.ino && b.ino && a.dev === b.dev && a.ino === b.ino);
}

module.exports = {
  isSupportedFileName,
  timestampedExportName,
  escapeGlob,
  fileNameFromPath,
  isLargeFile,
  LARGE_FILE_BYTES,
  normalizeUriForCompare,
  sameFileIdentity
};
