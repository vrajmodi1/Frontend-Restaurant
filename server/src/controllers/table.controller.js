import {
  createTable,
  getAllTablesQrZip,
  getTableById,
  getTableQrDownloadSvg,
  getTableQrPreview,
  listEligibleWaiters,
  listTables,
  regenerateTableQr,
  setTableStatus,
  updateTable,
} from '../services/table.service.js';
import { getClientIp } from '../utils/audit.js';
import { parsePositiveIntId } from '../utils/menuValidation.js';

export async function handleListTables(req, res, next) {
  try {
    const tables = await listTables(req.validatedQuery, req.user);
    return res.json({ success: true, tables });
  } catch (err) {
    return next(err);
  }
}

export async function handleListEligibleWaiters(_req, res, next) {
  try {
    const waiters = await listEligibleWaiters();
    return res.json({ success: true, waiters });
  } catch (err) {
    return next(err);
  }
}

export async function handleGetTable(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'table ID');
    const table = await getTableById(id, req.user);
    return res.json({ success: true, table });
  } catch (err) {
    return next(err);
  }
}

export async function handleCreateTable(req, res, next) {
  try {
    const table = await createTable(req.validatedBody, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(201).json({ success: true, table });
  } catch (err) {
    return next(err);
  }
}

export async function handleUpdateTable(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'table ID');
    const table = await updateTable(id, req.validatedBody, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, table });
  } catch (err) {
    return next(err);
  }
}

export async function handleSetTableStatus(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'table ID');
    const table = await setTableStatus(id, req.validatedBody.active, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, table });
  } catch (err) {
    return next(err);
  }
}

export async function handleGetTableQr(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'table ID');
    const qr = await getTableQrPreview(id);
    return res.json({ success: true, qr });
  } catch (err) {
    return next(err);
  }
}

export async function handleDownloadTableQr(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'table ID');
    const { filename, svg } = await getTableQrDownloadSvg(id);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(svg);
  } catch (err) {
    return next(err);
  }
}

export async function handleDownloadAllQr(_req, res, next) {
  try {
    const { filename, buffer } = await getAllTablesQrZip();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

export async function handleRegenerateTableQr(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'table ID');
    const qr = await regenerateTableQr(id, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, qr });
  } catch (err) {
    return next(err);
  }
}

