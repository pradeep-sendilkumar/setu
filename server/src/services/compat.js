// Which donor blood groups can be alerted for a patient's request.
// This is a conservative, rule-based table for matching donors, not for transfusion.
// The blood bank always cross-matches before anything is issued; have it reviewed
// by the blood bank's medical officer before real use.
//
// Most donors give whole blood; the blood bank then separates it into components,
// so the table depends on the component the patient needs.

const RED_CELLS = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
  Oh: ['Oh'], // Bombay patients can only receive from Bombay donors
};

// Whole blood carries the donor's plasma too, so keep the same ABO group;
// an Rh-negative donor can still give to an Rh-positive patient.
const WHOLE_BLOOD = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-'],
  'A+': ['A+', 'A-'],
  'B-': ['B-'],
  'B+': ['B+', 'B-'],
  'AB-': ['AB-'],
  'AB+': ['AB+', 'AB-'],
  Oh: ['Oh'],
};

// Plasma works the other way round: AB plasma suits everyone.
const PLASMA = {
  'O-': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'O+': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  'A-': ['A-', 'A+', 'AB-', 'AB+'],
  'A+': ['A-', 'A+', 'AB-', 'AB+'],
  'B-': ['B-', 'B+', 'AB-', 'AB+'],
  'B+': ['B-', 'B+', 'AB-', 'AB+'],
  'AB-': ['AB-', 'AB+'],
  'AB+': ['AB-', 'AB+'],
  Oh: ['Oh'],
};

// Platelets: same ABO group preferred; Rh-negative patients get Rh-negative donors.
const PLATELETS = WHOLE_BLOOD;

const TABLES = {
  whole_blood: WHOLE_BLOOD,
  packed_red_cells: RED_CELLS,
  plasma: PLASMA,
  platelets: PLATELETS,
};

function compatibleDonorGroups(patientGroup, component) {
  const table = TABLES[component];
  if (!table || !table[patientGroup]) throw new Error(`Unknown group/component: ${patientGroup}/${component}`);
  return table[patientGroup];
}

module.exports = { compatibleDonorGroups, TABLES };
