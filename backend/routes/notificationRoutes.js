import { Router } from 'express';
import Notification from '../models/Notification.js';
import { protect } from '../middleware/authMiddleware.js';
import { pageParams, pageMeta, validate, idParam } from '../lib/http.js';

const router = Router();

// Paginated notification history for the current user
router.get('/', protect, async (req, res) => {
  try {
    const paging = pageParams(req, 20);
    const filter = { userId: req.user._id };
    if (req.query.unread === 'true') filter.isRead = false;
    const [notifications, total, unread] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).select('-emailError -smsError'),
      Notification.countDocuments(filter), Notification.countDocuments({ userId: req.user._id, isRead: false })
    ]);
    res.json({ notifications, unread, pagination: pageMeta(total, paging) });
  } catch (err) {
    console.error('[notifications] list error:', err.message);
    res.status(500).json({ message: 'Failed to load notifications' });
  }
});

// Get unread count
router.get('/unread-count', protect, async (req, res) => {
  try {
    const count = await Notification.countDocuments({ userId: req.user._id, isRead: false });
    res.json({ count });
  } catch (err) {
    console.error('[notifications] unread-count error:', err.message);
    res.status(500).json({ message: 'Failed to get unread count' });
  }
});

// Mark a single notification as read
router.patch('/:id/read', protect, validate(idParam()), async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { isRead: true, readAt: new Date() },
      { new: true }
    );
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json({ notification });
  } catch (err) {
    console.error('[notifications] mark-read error:', err.message);
    res.status(500).json({ message: 'Failed to mark notification as read' });
  }
});

// Mark all of the user's notifications as read
router.patch('/read-all', protect, async (req, res) => {
  try {
    await Notification.updateMany(
      { userId: req.user._id, isRead: false },
      { isRead: true, readAt: new Date() }
    );
    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    console.error('[notifications] mark-all-read error:', err.message);
    res.status(500).json({ message: 'Failed to mark all notifications as read' });
  }
});

// Delete a notification (only the owner can delete their own)
router.delete('/:id', protect, validate(idParam()), async (req, res) => {
  try {
    const notification = await Notification.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.json({ message: 'Notification deleted' });
  } catch (err) {
    console.error('[notifications] delete error:', err.message);
    res.status(500).json({ message: 'Failed to delete notification' });
  }
});

export default router;
