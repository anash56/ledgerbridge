const {
  notificationIdSchema,
  notificationListQuerySchema,
  setRecipientSchema,
  simulatorTestSchema,
  simulatorStatusSchema,
} = require('../validators/notification.validators');

function createNotificationController({ notificationService }) {
  async function list(req, res, next) {
    try { const filters = notificationListQuerySchema.parse(req.query); const result = await notificationService.list(req.user, filters); return res.status(200).json({ success: true, data: result }); }
    catch (error) { return next(error); }
  }
  async function get(req, res, next) {
    try { const id = notificationIdSchema.parse(req.params.notificationId); const notification = await notificationService.get(req.user, id); return res.status(200).json({ success: true, data: { notification } }); }
    catch (error) { return next(error); }
  }
  async function setRecipient(req, res, next) {
    try { const input = setRecipientSchema.parse(req.body); const organization = await notificationService.setRecipient(req.user, input.phoneNumber); return res.status(200).json({ success: true, data: { organization } }); }
    catch (error) { return next(error); }
  }
  async function capabilities(req, res, next) {
    try { const data = await notificationService.getCapabilities(req.user); return res.status(200).json({ success: true, data }); }
    catch (error) { return next(error); }
  }
  async function recipient(req, res, next) {
    try { const organization = await notificationService.getRecipient(req.user); return res.status(200).json({ success: true, data: { organization } }); }
    catch (error) { return next(error); }
  }
  async function retry(req, res, next) {
    try { const id = notificationIdSchema.parse(req.params.notificationId); const notification = await notificationService.retry(req.user, id); return res.status(200).json({ success: true, data: { notification } }); }
    catch (error) { return next(error); }
  }
  async function simulatorTest(req, res, next) {
    try { const input = simulatorTestSchema.parse(req.body); const notification = await notificationService.simulatorTest(req.user, input.message); return res.status(201).json({ success: true, data: { notification } }); }
    catch (error) { return next(error); }
  }
  async function simulatorStatus(req, res, next) {
    try { const id = notificationIdSchema.parse(req.params.notificationId); const input = simulatorStatusSchema.parse(req.body); const notification = await notificationService.updateSimulatorStatus(req.user, id, input.status); return res.status(200).json({ success: true, data: { notification } }); }
    catch (error) { return next(error); }
  }
  return { list, get, setRecipient, recipient, capabilities, retry, simulatorTest, simulatorStatus };
}
module.exports = { createNotificationController };
