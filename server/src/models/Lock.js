const mongoose = require('mongoose');

// Simple shared locks so that, with several servers, only one runs the scheduler.
const lockSchema = new mongoose.Schema({ _id: String, owner: String, until: Date });
module.exports = mongoose.model('Lock', lockSchema);
