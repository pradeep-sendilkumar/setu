// Demo data: the Mandya blood centres from the research + ~180 fake donors.
// Run with: npm run seed   (this WIPES the RaktSetu database first)
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/db');
const { User, BloodBank, Request, Alert, Donation, Otp, Counter, Chat, MessageLog, Lock, BLOOD_GROUPS, COMPONENTS } = require('../src/models');
const { TALUK_CENTRES } = require('../src/util');

// Fixed random seed so every run gives the same demo data
let s = 20261202;
const rand = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (pairs) => {
  const total = pairs.reduce((n, [, w]) => n + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) < 0) return v;
  return pairs[0][0];
};
const DAY = 86400000;

// Scatter a point within `km` of a centre [lng, lat]
function scatter([lng, lat], km) {
  const d = (Math.sqrt(rand()) * km) / 111;
  const a = rand() * 2 * Math.PI;
  return [+(lng + (d * Math.cos(a)) / Math.cos((lat * Math.PI) / 180)).toFixed(5), +(lat + d * Math.sin(a)).toFixed(5)];
}

const BANKS = [
  {
    name: 'MIMS Blood Centre',
    hospitalName: 'MIMS Hospital, Mandya',
    type: 'Government',
    address: 'Bangalore–Mysore Road, Mandya 571401',
    taluk: 'Mandya',
    phone: '08232-222086', // from a WHO listing in the research: confirm before launch
    location: { type: 'Point', coordinates: [76.8955, 12.5205] },
    detailsConfirmed: false,
  },
  {
    name: 'Adichunchanagiri Hospital Blood Bank',
    hospitalName: 'Adichunchanagiri Hospital, B.G. Nagara',
    type: 'Private',
    address: 'B.G. Nagara, Nagamangala taluk 571448',
    taluk: 'Nagamangala',
    phone: '08234-287285',
    location: { type: 'Point', coordinates: [76.742, 12.896] },
    detailsConfirmed: false,
  },
  {
    name: 'Sanjeevini Blood Centre',
    hospitalName: 'Sanjeevini Blood Centre, Mandya',
    type: 'Unknown',
    address: 'Address to be confirmed',
    taluk: 'Mandya',
    phone: '',
    location: { type: 'Point', coordinates: [76.902, 12.531] }, // placeholder location in Mandya city
    detailsConfirmed: false,
  },
];

// Rough Indian blood group mix (O+ and B+ most common, negatives ~5%)
const GROUP_MIX = [['O+', 36], ['B+', 31], ['A+', 21], ['AB+', 7], ['O-', 1.6], ['B-', 1.4], ['A-', 1.2], ['AB-', 0.5], ['Oh', 0.3]];
const TALUK_DONORS = { Mandya: 55, Maddur: 28, Srirangapatna: 20, Pandavapura: 16, Nagamangala: 20, Malavalli: 22, 'K.R. Pet': 19 };
const SOURCES = [['blood_bank_counter', 12], ['blood_bank_qr', 18], ['camp', 22], ['college', 20], ['local_group', 10], ['recipient_family', 6], ['whatsapp_group', 8], ['sms_invite', 4]];
const FIRST = ['Kavya', 'Ravi', 'Manjunath', 'Shwetha', 'Prakash', 'Divya', 'Suresh', 'Lakshmi', 'Naveen', 'Pooja', 'Harish', 'Asha', 'Girish', 'Rekha', 'Mahesh', 'Sunitha', 'Kiran', 'Bhavya', 'Raghu', 'Anitha', 'Chethan', 'Deepa', 'Santhosh', 'Sowmya', 'Venkatesh', 'Nandini', 'Shivu', 'Meghana', 'Darshan', 'Ramya'];
const LAST = ['Gowda', 'K', 'M', 'S', 'R', 'B', 'N', 'H', 'Shetty', 'Rao'];

function stockFor() {
  const stock = [];
  for (const group of BLOOD_GROUPS.filter((g) => g !== 'Oh')) {
    const common = ['O+', 'B+', 'A+'].includes(group);
    for (const component of COMPONENTS) {
      const base = component === 'packed_red_cells' ? 12 : component === 'whole_blood' ? 4 : component === 'plasma' ? 10 : 3;
      stock.push({ group, component, units: Math.max(0, Math.round(base * (common ? 1 + rand() : rand() * 0.6))) });
    }
  }
  return stock;
}

async function main() {
  await connectDB();
  console.log('🧹 Clearing RaktSetu collections...');
  await Promise.all([User, BloodBank, Request, Alert, Donation, Otp, Counter, Chat, MessageLog, Lock].map((m) => m.deleteMany({})));
  await Promise.all([User, BloodBank, Request, Alert, Chat, MessageLog].map((m) => m.syncIndexes()));

  const banks = await BloodBank.insertMany(
    BANKS.map((b, i) => ({ ...b, stock: stockFor(), stockUpdatedAt: new Date(Date.now() - (i === 2 ? 3 * DAY : i * 2 * 3600 * 1000)) }))
  );
  console.log(`🏥 ${banks.length} blood centres`);

  // Staff logins (log in on the hidden /staff page with these numbers; the OTP shows on screen in demo mode).
  // Change them to your team's own numbers before switching on real SMS.
  const staffPhones = (process.env.SEED_STAFF_PHONES || '9000000001,9000000002,9000000003').split(',');
  const staff = await User.insertMany(
    banks.map((b, i) => ({ phone: `+91${staffPhones[i].trim()}`, name: `${b.name.split(' ')[0]} staff`, role: 'staff', bloodBank: b._id, lang: 'en', demo: true }))
  );
  staff.forEach((u, i) => console.log(`👩‍⚕️ Staff login for ${banks[i].name}: ${u.phone.slice(3)}`));

  const donors = [];
  let n = 0;
  for (const [taluk, count] of Object.entries(TALUK_DONORS)) {
    for (let i = 0; i < count; i++) {
      n += 1;
      // In Mandya city, put a good share close to MIMS so the first ring has donors
      const centre = taluk === 'Mandya' && i < 30 ? BANKS[0].location.coordinates : TALUK_CENTRES[taluk];
      const km = taluk === 'Mandya' && i < 30 ? 3.5 : 7;
      const sex = rand() < 0.68 ? 'M' : 'F';
      const plateletDonor = rand() < 0.2;
      const donated = rand();
      const lastDonationAt = donated < 0.35 ? undefined : new Date(Date.now() - Math.floor(20 + rand() * 300) * DAY);
      // Most demo donors are already checked at a blood bank; some still wait for their check-up
      const vRoll = rand();
      const nearestBank = ['Nagamangala', 'K.R. Pet'].includes(taluk) ? 1 : 0;
      const verification =
        vRoll < 0.85
          ? { status: 'verified', bloodBank: null, verifiedAt: new Date(Date.now() - Math.floor(rand() * 120) * DAY), _bank: nearestBank }
          : vRoll < 0.93
            ? { status: 'scheduled', _bank: 0, appointmentAt: null }
            : { status: 'pending' };
      donors.push({
        phone: `+915550${String(n).padStart(6, '0')}`, // +91 5... never belongs to a real mobile
        name: `${pick(FIRST)} ${pick(LAST)}`,
        sex,
        lang: rand() < 0.7 ? 'kn' : 'en',
        activeRole: 'donor',
        demo: true,
        donor: {
          code: `D${String(n).padStart(4, '0')}`,
          bloodGroup: weighted(GROUP_MIX),
          location: { type: 'Point', coordinates: scatter(centre, km) },
          taluk,
          available: rand() < 0.85,
          plateletDonor,
          dengueStandby: plateletDonor && rand() < 0.5,
          lastDonationAt,
          lastDonationComponent: lastDonationAt ? (plateletDonor && rand() < 0.4 ? 'platelets' : 'whole_blood') : undefined,
          preScreenOk: true,
          consentAt: new Date(Date.now() - Math.floor(rand() * 200) * DAY),
          joinedVia: weighted(SOURCES),
          alertsSent: 0,
          alertsAnswered: 0,
          verification,
        },
      });
    }
  }
  // Make sure rare groups exist for demos: one Bombay donor and a few O− (all verified)
  donors[5].donor.bloodGroup = 'Oh';
  donors[60].donor.bloodGroup = 'O-';
  donors[120].donor.bloodGroup = 'O-';
  for (const i of [5, 60, 120]) donors[i].donor.verification = { status: 'verified', verifiedAt: new Date(), _bank: 0 };

  // Fill in blood banks and check-up times (tomorrow, from 10:00 India time, two per half hour)
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + DAY));
  let slot = 0;
  for (const d of donors) {
    const v = d.donor.verification;
    if (v._bank !== undefined) v.bloodBank = banks[v._bank]._id;
    if (v.status === 'verified') {
      v.testedGroup = d.donor.bloodGroup;
      v.selfReportedGroup = d.donor.bloodGroup;
      v.verifiedBy = staff[v._bank ?? 0]._id;
    }
    if (v.status === 'scheduled') {
      const minutes = 10 * 60 + Math.floor(slot++ / 2) * 30;
      v.appointmentAt = new Date(`${tomorrow}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+05:30`);
      v.selfReportedGroup = d.donor.bloodGroup;
    }
    if (v.status === 'pending') v.selfReportedGroup = d.donor.bloodGroup;
    delete v._bank;
  }
  await User.insertMany(donors);
  await Counter.create({ _id: 'donor', seq: n });

  const byGroup = {};
  for (const d of donors) byGroup[d.donor.bloodGroup] = (byGroup[d.donor.bloodGroup] || 0) + 1;
  console.log(`🩸 ${donors.length} demo donors:`, Object.entries(byGroup).map(([g, c]) => `${g} ${c}`).join(', '));
  const vCount = {};
  for (const d of donors) vCount[d.donor.verification.status] = (vCount[d.donor.verification.status] || 0) + 1;
  console.log('   Verification:', Object.entries(vCount).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log('✅ Seed done.');
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error('❌ Seed failed:', e.message);
  await mongoose.disconnect();
  process.exit(1);
});
