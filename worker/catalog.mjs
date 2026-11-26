function secureLink(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Meeting link must use HTTPS');
  return url.href;
}

function normalizeTutor(tutor) {
  if (!/^[a-z0-9-]{1,60}$/.test(tutor.id) || !tutor.name?.trim() || !tutor.subject?.trim() ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(tutor.accountEmail) || !Number.isInteger(tutor.amount) || tutor.amount < 1000 ||
      !Number.isInteger(tutor.minutes) || tutor.minutes < 15 || tutor.minutes > 180 || !Array.isArray(tutor.slots)) throw new Error('Invalid tutor catalog');
  const slots = tutor.slots.map(slot => {
    const startsAt = Date.parse(slot.startsAt);
    if (!Number.isFinite(startsAt) || !slot.meetingLabel?.trim()) throw new Error('Invalid tutor availability');
    return {startsAt, meetingLabel: slot.meetingLabel, meetingUrl: secureLink(slot.meetingUrl)};
  }).sort((a, b) => a.startsAt - b.startsAt);
  if (slots.some((slot, index) => index && slot.startsAt - slots[index - 1].startsAt < tutor.minutes * 60000)) throw new Error('Overlapping tutor slots');
  return {...tutor, accountEmail: tutor.accountEmail.toLowerCase(), slots};
}

async function tutorCatalog(env) {
  const approved = await approvedTutors(env, Date.now());
  let curated = [];
  if (env.TUTOR_CATALOG_JSON) {
    curated = JSON.parse(env.TUTOR_CATALOG_JSON).map(normalizeTutor);
  }
  const tutors = [...approved, ...curated];
  if (new Set(tutors.map(tutor => tutor.id)).size !== tutors.length) throw new Error('Invalid tutor catalog');
  const methods = tutors.length ? paymentMethods(env, 'live') : [];
  return {tutors, mode: 'live', checkout: methods.length > 0, methods};
}
