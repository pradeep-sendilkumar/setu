// Demo only (DEMO_AUTORESPOND=true): seeded fake donors answer their alerts and calls
// by themselves, so the search can be watched widening ring by ring.
const ACCEPT = 0.25;
const DECLINE = 0.25; // the rest don't answer the alert, so they get the automatic call

function schedule(alerts, donors) {
  const demoIds = new Set(donors.filter((d) => d.demo).map((d) => String(d._id)));
  for (const a of alerts) {
    if (!demoIds.has(String(a.donor))) continue; // real people answer for themselves
    const roll = Math.random();
    if (roll >= ACCEPT + DECLINE) continue;
    const action = roll < ACCEPT ? 'accept' : 'decline';
    setTimeout(() => {
      require('./matcher')
        .respond(a._id, action, 'demo')
        .catch((e) => console.error('Demo responder:', e.message));
    }, 4000 + Math.random() * 20000).unref();
  }
}

/** A demo donor picks up the automatic call: presses 1, 2, or doesn't answer. */
function answerCall(alert) {
  const roll = Math.random();
  const digit = roll < 0.45 ? '1' : roll < 0.75 ? '2' : '';
  setTimeout(() => {
    require('./matcher')
      .handleCallKey(alert.token, digit)
      .catch((e) => console.error('Demo call:', e.message));
  }, 5000 + Math.random() * 8000).unref();
}

module.exports = { schedule, answerCall };
