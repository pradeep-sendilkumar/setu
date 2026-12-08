// SMS texts in English and Kannada. Keep Kannada short: a Unicode SMS holds ~70 characters per part.
// Kannada wording should be reviewed by a native speaker before launch.
const config = require('../config');

const COMPONENT = {
  en: { whole_blood: 'whole blood', packed_red_cells: 'packed red cells', platelets: 'platelets', plasma: 'plasma' },
  kn: { whole_blood: 'ಸಂಪೂರ್ಣ ರಕ್ತ', packed_red_cells: 'ಕೆಂಪು ರಕ್ತ ಕಣ', platelets: 'ಪ್ಲೇಟ್‌ಲೆಟ್ಸ್', plasma: 'ಪ್ಲಾಸ್ಮಾ' },
};

const fmt = (d) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const fmtDay = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const link = (token) => `${config.clientUrl}/r/${token}`;
const groupLabel = (g) => (g === 'Oh' ? 'Bombay (Oh)' : g);

const T = {
  otp: {
    en: ({ code }) => `${code} is your RaktSetu OTP. Valid for 5 minutes. Do not share it with anyone.`,
    kn: ({ code }) => `${code} ನಿಮ್ಮ ರಕ್ತಸೇತು OTP. 5 ನಿಮಿಷ ಮಾನ್ಯ. ಯಾರೊಂದಿಗೂ ಹಂಚಬೇಡಿ.`,
  },
  alert: {
    en: ({ r, bank, token }) =>
      `RaktSetu: ${groupLabel(r.bloodGroup)} ${COMPONENT.en[r.component]} needed at ${bank.hospitalName} by ${fmt(r.deadline)}. Verified by the blood bank. Can you donate? Answer here: ${link(token)} RaktSetu never asks for money.`,
    kn: ({ r, bank, token }) =>
      `ರಕ್ತಸೇತು: ${bank.hospitalName}ನಲ್ಲಿ ${groupLabel(r.bloodGroup)} ${COMPONENT.kn[r.component]} ಬೇಕು, ${fmt(r.deadline)}ರೊಳಗೆ. ಪರಿಶೀಲಿತ. ಉತ್ತರಿಸಿ: ${link(token)} ಹಣ ಕೇಳುವುದಿಲ್ಲ.`,
  },
  accepted: {
    en: ({ bank, r, token }) =>
      `Thank you! Please go to ${bank.name} before ${fmt(r.deadline)}. The blood bank will call you with a time. If you can't come: ${link(token)}`,
    kn: ({ bank, r, token }) =>
      `ಧನ್ಯವಾದಗಳು! ${fmt(r.deadline)}ರೊಳಗೆ ${bank.name}ಗೆ ಬನ್ನಿ. ರಕ್ತ ನಿಧಿ ಕರೆ ಮಾಡುತ್ತದೆ. ಬರಲಾಗದಿದ್ದರೆ: ${link(token)}`,
  },
  backup: {
    en: () => `Thank you! You are a backup donor for this request. We will message you only if you are needed.`,
    kn: () => `ಧನ್ಯವಾದಗಳು! ನೀವು ಬ್ಯಾಕಪ್ ದಾನಿ. ಅಗತ್ಯವಿದ್ದರೆ ಮಾತ್ರ ಸಂದೇಶ ಕಳುಹಿಸುತ್ತೇವೆ.`,
  },
  promoted: {
    en: ({ bank, r, token }) =>
      `RaktSetu: You are needed now! Please go to ${bank.name} before ${fmt(r.deadline)}. If you can't come: ${link(token)}`,
    kn: ({ bank, r, token }) => `ರಕ್ತಸೇತು: ಈಗ ನಿಮ್ಮ ಅಗತ್ಯವಿದೆ! ${fmt(r.deadline)}ರೊಳಗೆ ${bank.name}ಗೆ ಬನ್ನಿ. ಬರಲಾಗದಿದ್ದರೆ: ${link(token)}`,
  },
  notNeeded: {
    en: () => `RaktSetu: Enough donors have come forward for this request. Thank you for being ready to help!`,
    kn: () => `ರಕ್ತಸೇತು: ಈ ವಿನಂತಿಗೆ ಸಾಕಷ್ಟು ದಾನಿಗಳು ಸಿಕ್ಕಿದ್ದಾರೆ. ಸಿದ್ಧರಾಗಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು!`,
  },
  donated: {
    en: ({ bank, next }) => `Thank you for donating at ${bank.name}! Your blood helps save a life. You can donate again from ${fmtDay(next)}.`,
    kn: ({ bank, next }) => `${bank.name}ನಲ್ಲಿ ರಕ್ತದಾನಕ್ಕೆ ಧನ್ಯವಾದಗಳು! ${fmtDay(next)}ರಿಂದ ಮತ್ತೆ ದಾನ ಮಾಡಬಹುದು.`,
  },
  reqVerified: {
    en: ({ r }) => `RaktSetu: Request ${r.code} is verified by the blood bank. We are now alerting nearby donors.`,
    kn: ({ r }) => `ರಕ್ತಸೇತು: ವಿನಂತಿ ${r.code} ಪರಿಶೀಲಿಸಲಾಗಿದೆ. ಹತ್ತಿರದ ದಾನಿಗಳಿಗೆ ತಿಳಿಸಲಾಗುತ್ತಿದೆ.`,
  },
  reqRejected: {
    en: ({ r }) => `RaktSetu: Request ${r.code} could not be verified by the blood bank. Please contact the blood bank directly.`,
    kn: ({ r }) => `ರಕ್ತಸೇತು: ವಿನಂತಿ ${r.code} ಪರಿಶೀಲನೆ ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ರಕ್ತ ನಿಧಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ.`,
  },
  reqFulfilled: {
    en: ({ r }) => `RaktSetu: Enough donors have accepted request ${r.code}. The blood bank will coordinate with them.`,
    kn: ({ r }) => `ರಕ್ತಸೇತು: ವಿನಂತಿ ${r.code}ಗೆ ಸಾಕಷ್ಟು ದಾನಿಗಳು ಒಪ್ಪಿದ್ದಾರೆ. ರಕ್ತ ನಿಧಿ ಸಂಯೋಜಿಸುತ್ತದೆ.`,
  },
  transfused: {
    en: ({ r }) => `RaktSetu: The blood bank confirms the patient (request ${r.code}) has received the blood. Wishing a quick recovery. Thank you for using RaktSetu.`,
    kn: ({ r }) => `ರಕ್ತಸೇತು: ವಿನಂತಿ ${r.code} ರೋಗಿಗೆ ರಕ್ತ ನೀಡಲಾಗಿದೆ ಎಂದು ರಕ್ತ ನಿಧಿ ದೃಢಪಡಿಸಿದೆ. ಶೀಘ್ರ ಗುಣಮುಖರಾಗಲಿ.`,
  },
  reachedPatient: {
    en: () => `RaktSetu: Your blood has reached the patient. Thank you for saving a life ❤️`,
    kn: () => `ರಕ್ತಸೇತು: ನಿಮ್ಮ ರಕ್ತ ರೋಗಿಗೆ ತಲುಪಿದೆ. ಜೀವ ಉಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು ❤️`,
  },
  verified: {
    en: ({ group }) => `RaktSetu: You are now a verified donor ✓ Your tested blood group is ${groupLabel(group)}. We will alert you when a verified request near you needs your help.`,
    kn: ({ group }) => `ರಕ್ತಸೇತು: ನೀವು ಈಗ ಪರಿಶೀಲಿತ ದಾನಿ ✓ ನಿಮ್ಮ ರಕ್ತದ ಗುಂಪು ${groupLabel(group)}. ಅಗತ್ಯವಿದ್ದಾಗ ತಿಳಿಸುತ್ತೇವೆ.`,
  },
  notEligible: {
    en: ({ reason, recheck }) => `RaktSetu: Thank you for coming. You can't donate right now (${reason}). Please book a check-up again from ${fmtDay(recheck)}.`,
    kn: ({ reason, recheck }) => `ರಕ್ತಸೇತು: ಬಂದಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ. ಈಗ ದಾನ ಮಾಡಲು ಆಗುವುದಿಲ್ಲ (${reason}). ${fmtDay(recheck)}ರಿಂದ ಮತ್ತೆ ತಪಾಸಣೆ ಬುಕ್ ಮಾಡಿ.`,
  },
  checkupBooked: {
    en: ({ bank, at }) => `RaktSetu: Check-up booked at ${bank.name} on ${fmt(at)}. Please bring an ID. The blood bank will test your blood group.`,
    kn: ({ bank, at }) => `ರಕ್ತಸೇತು: ${bank.name}ನಲ್ಲಿ ${fmt(at)} ತಪಾಸಣೆ ಬುಕ್ ಆಗಿದೆ. ಗುರುತಿನ ಚೀಟಿ ತನ್ನಿ.`,
  },
};

function message(key, lang, data = {}) {
  const t = T[key];
  return (t[lang] || t.en)(data);
}

module.exports = { message, fmt, fmtDay, COMPONENT, groupLabel };
