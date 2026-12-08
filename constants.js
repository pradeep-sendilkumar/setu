// 'Oh' is the Bombay blood group.
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-', 'Oh'];
const COMPONENTS = ['whole_blood', 'packed_red_cells', 'platelets', 'plasma'];
const TALUKS = ['Mandya', 'Maddur', 'Srirangapatna', 'Pandavapura', 'Nagamangala', 'Malavalli', 'K.R. Pet'];
// Decided in the research: these groups search the whole district straight away.
const RARE_GROUPS = ['O-', 'AB-', 'Oh'];
const JOIN_SOURCES = ['blood_bank_counter', 'blood_bank_qr', 'camp', 'college', 'local_group', 'recipient_family', 'whatsapp_group', 'sms_invite', 'website'];

const mongoose = require('mongoose');

const pointSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], required: true }, // [longitude, latitude]
  },
  { _id: false }
);

const VERIFICATION = ['pending', 'scheduled', 'verified', 'not_eligible'];

module.exports = { VERIFICATION, BLOOD_GROUPS, COMPONENTS, TALUKS, RARE_GROUPS, JOIN_SOURCES, pointSchema };
