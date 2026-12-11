const {
  createOrderSchema,
  updateOrderSchema,
  orderIdSchema,
  orderListQuerySchema,
  orderDecisionSchema,
} = require('../validators/order.validators');

function createOrderController({ orderService }) {
  async function create(req, res, next) {
    try {
      const input = createOrderSchema.parse(req.body);
      const order = await orderService.createOrder(req.user, input);
      return res.status(201).json({ success: true, data: { order } });
    } catch (error) { return next(error); }
  }

  async function list(req, res, next) {
    try {
      const filters = orderListQuerySchema.parse(req.query);
      const result = await orderService.listOrders(req.user, filters);
      return res.status(200).json({ success: true, data: result });
    } catch (error) { return next(error); }
  }

  async function get(req, res, next) {
    try {
      const orderId = orderIdSchema.parse(req.params.orderId);
      const order = await orderService.getOrder(req.user, orderId);
      return res.status(200).json({ success: true, data: { order } });
    } catch (error) { return next(error); }
  }

  async function update(req, res, next) {
    try {
      const orderId = orderIdSchema.parse(req.params.orderId);
      const input = updateOrderSchema.parse(req.body);
      const order = await orderService.updateOrder(req.user, orderId, input);
      return res.status(200).json({ success: true, data: { order } });
    } catch (error) { return next(error); }
  }

  async function approve(req, res, next) {
    try {
      const orderId = orderIdSchema.parse(req.params.orderId);
      const input = orderDecisionSchema.parse(req.body ?? {});
      const order = await orderService.decideOrder(req.user, orderId, 'APPROVE', input.reason);
      return res.status(200).json({ success: true, data: { order } });
    } catch (error) { return next(error); }
  }

  async function reject(req, res, next) {
    try {
      const orderId = orderIdSchema.parse(req.params.orderId);
      const input = orderDecisionSchema.parse(req.body ?? {});
      const order = await orderService.decideOrder(req.user, orderId, 'REJECT', input.reason);
      return res.status(200).json({ success: true, data: { order } });
    } catch (error) { return next(error); }
  }

  return { create, list, get, update, approve, reject };
}

module.exports = { createOrderController };
