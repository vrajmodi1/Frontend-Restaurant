import {
  approveOrder,
  cancelGuestOrder,
  cancelOrderByStaff,
  getGuestMenuBootstrap,
  getGuestMenuItems,
  getGuestOrderById,
  getWaiterDashboard,
  listGuestOrders,
  listKitchenOrders,
  listPendingApprovalOrders,
  markOrderServed,
  placeGuestOrder,
  rejectPendingOrder,
  transitionKitchenOrder,
} from '../services/order.service.js';
import { getClientIp } from '../utils/audit.js';
import { parsePositiveIntId } from '../utils/menuValidation.js';

export async function handleGuestMenuBootstrap(req, res, next) {
  try {
    const data = await getGuestMenuBootstrap(req.headers['x-session-token']);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleGuestMenuItems(req, res, next) {
  try {
    const data = await getGuestMenuItems(req.headers['x-session-token'], req.validatedQuery);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handlePlaceGuestOrder(req, res, next) {
  try {
    const result = await placeGuestOrder(req.headers['x-session-token'], req.validatedBody, {
      headerIdemKey: req.headers['idempotency-key'],
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function handleListGuestOrders(req, res, next) {
  try {
    const data = await listGuestOrders(req.headers['x-session-token']);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleGetGuestOrder(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await getGuestOrderById(req.headers['x-session-token'], orderId);
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleCancelGuestOrder(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await cancelGuestOrder(
      req.headers['x-session-token'],
      orderId,
      req.validatedBody.reason,
      {
        ipAddress: getClientIp(req),
        io: req.app.get('io'),
      }
    );
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleApproveOrder(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await approveOrder(orderId, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleListPendingOrders(req, res, next) {
  try {
    const orders = await listPendingApprovalOrders(req.user);
    return res.json({ success: true, orders });
  } catch (err) {
    return next(err);
  }
}

export async function handleRejectOrder(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await rejectPendingOrder(orderId, req.validatedBody.reason, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleListKitchenOrders(_req, res, next) {
  try {
    const data = await listKitchenOrders();
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleStartPreparing(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await transitionKitchenOrder(orderId, 'PREPARING', {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleMarkReady(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await transitionKitchenOrder(orderId, 'READY', {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleWaiterDashboard(req, res, next) {
  try {
    const data = await getWaiterDashboard(req.user);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function handleMarkServed(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await markOrderServed(orderId, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

export async function handleStaffCancelOrder(req, res, next) {
  try {
    const orderId = parsePositiveIntId(req.params.id, 'order ID');
    const order = await cancelOrderByStaff(orderId, req.validatedBody.reason, {
      actor: req.user,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, order });
  } catch (err) {
    return next(err);
  }
}

