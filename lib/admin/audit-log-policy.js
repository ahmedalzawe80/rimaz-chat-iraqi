'use strict';

function projectAuditLogForViewer(item, canViewDetails = false) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const projected = {
    id: item.id,
    at: item.at,
    actor: item.actor,
    method: item.method,
    path: item.path,
    status: item.status,
    eventLabel: item.eventLabel || item.action || '',
    member: item.member || item.actor || '',
    secondMember: '',
    room: '',
    ip: '',
    target: '',
    action: '',
    details: ''
  };
  if (canViewDetails) {
    projected.secondMember = item.secondMember || item.target || '';
    projected.room = item.room || '';
    projected.ip = item.ip || '';
    projected.target = item.target || '';
    projected.action = item.action || '';
    projected.details = item.details || '';
  }
  return projected;
}

function projectAuditLogsForViewer(items, canViewDetails = false) {
  return (Array.isArray(items) ? items : [])
    .map(item => projectAuditLogForViewer(item, canViewDetails))
    .filter(Boolean);
}

module.exports = { projectAuditLogForViewer, projectAuditLogsForViewer };
