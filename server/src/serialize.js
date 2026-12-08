// What each kind of viewer is allowed to see. Phone numbers only ever go to the
// owner and to blood bank staff.
const { nextEligibleDate } = require('./services/eligibility');
const { bearingFor, maskPhone } = require('./util');

function me(user) {
  const d = user.donor;
  return {
    id: user._id,
    phone: user.phone,
    phoneMasked: maskPhone(user.phone),
    name: user.name,
    sex: user.sex,
    lang: user.lang,
    role: user.role,
    activeRole: user.activeRole,
    bloodBank: user.bloodBank,
    donor: d
      ? {
          code: d.code,
          bloodGroup: d.bloodGroup,
          taluk: d.taluk,
          location: d.location?.coordinates,
          available: d.available,
          plateletDonor: d.plateletDonor,
          dengueStandby: d.dengueStandby,
          lastDonationAt: d.lastDonationAt,
          lastDonationComponent: d.lastDonationComponent,
          nextEligibleAt: nextEligibleDate(user, 'whole_blood'),
          nextPlateletEligibleAt: d.plateletDonor ? nextEligibleDate(user, 'platelets') : null,
          joinedVia: d.joinedVia,
          verification: d.verification
            ? {
                status: d.verification.status,
                bloodBank: d.verification.bloodBank,
                appointmentAt: d.verification.appointmentAt,
                testedGroup: d.verification.testedGroup,
                verifiedAt: d.verification.verifiedAt,
                reason: d.verification.reason,
                recheckAt: d.verification.recheckAt,
              }
            : { status: 'pending' },
          alertsSent: d.alertsSent,
          alertsAnswered: d.alertsAnswered,
        }
      : null,
  };
}

function bank(b, withStock = false) {
  if (!b) return null;
  const out = {
    id: b._id,
    name: b.name,
    hospitalName: b.hospitalName,
    type: b.type,
    address: b.address,
    taluk: b.taluk,
    phone: b.phone,
    location: b.location?.coordinates,
    detailsConfirmed: b.detailsConfirmed,
    stockUpdatedAt: b.stockUpdatedAt,
  };
  if (withStock) out.stock = b.stock;
  return out;
}

/** A request as its requester or staff sees it. Donors appear only by code and distance. */
function request(r, alerts = [], { staff = false } = {}) {
  return {
    id: r._id,
    code: r.code,
    status: r.status,
    patient: r.patient,
    relation: r.relation,
    bloodGroup: r.bloodGroup,
    component: r.component,
    units: r.units,
    backups: r.backups,
    needed: r.units + r.backups,
    deadline: r.deadline,
    emergency: r.emergency,
    reason: r.reason,
    requisitionNo: r.requisitionNo,
    acceptedCount: r.acceptedCount,
    alertMode: r.alertMode || 'demo',
    transfusion: { given: !!r.transfusion?.given, awaiting: !!r.transfusion?.awaiting, at: r.transfusion?.at },
    bank: r.bloodBank && r.bloodBank.name ? bank(r.bloodBank) : r.bloodBank,
    verification: { verifiedAt: r.verification?.verifiedAt, checks: r.verification?.checks, rejectReason: r.verification?.rejectReason },
    search: r.search,
    timeline: r.timeline,
    createdAt: r.createdAt,
    raisedBy: staff && r.raisedBy?.phone ? { name: r.raisedBy.name, phone: r.raisedBy.phone } : undefined,
    alerts: alerts.map((a) => ({
      id: a._id,
      donorCode: a.donor?.donor?.code,
      donorGroup: a.donor?.donor?.bloodGroup,
      donorName: staff ? a.donor?.name : undefined,
      donorPhone: staff ? a.donor?.phone : undefined,
      ring: a.ring,
      batch: a.batch,
      distanceKm: a.distanceKm,
      bearing: bearingFor(a._id),
      status: a.status,
      role: a.role,
      arrival: a.arrival,
      respondedAt: a.respondedAt,
      respondedVia: a.respondedVia,
      unverifiedDonor: a.unverifiedDonor,
      call: a.call?.status || null,
    })),
  };
}

module.exports = { me, bank, request };
