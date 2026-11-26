const sampleTutors = [
  {id: 'sample-maya', name: 'Maya', subject: 'Mathematics', amount: 80000, minutes: 60, bio: 'Algebra, geometry, and exam practice.', tone: 'lavender'},
  {id: 'sample-aarav', name: 'Aarav', subject: 'Physics', amount: 95000, minutes: 60, bio: 'Mechanics, electricity, and problem solving.', tone: 'lime'},
  {id: 'sample-nisha', name: 'Nisha', subject: 'English', amount: 65000, minutes: 45, bio: 'Writing, grammar, and reading comprehension.', tone: 'peach'},
  {id: 'sample-rohan', name: 'Rohan', subject: 'Computer Science', amount: 90000, minutes: 60, bio: 'Programming fundamentals and Python exercises.', tone: 'sky'},
  {id: 'sample-anika', name: 'Anika', subject: 'Chemistry', amount: 85000, minutes: 60, bio: 'Chemical equations, organic chemistry, and revision.', tone: 'lavender'}
];

function sampleTimes(tutor, now) {
  const day = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  const dayStart = Date.parse(day + 'T00:00:00+05:45');
  const shift = sampleTutors.indexOf(tutor) % 3;
  return Array.from({length: 7}, (_, offset) => [10 + shift, 15 + shift].map(hour => ({
    startsAt: dayStart + ((offset + 1) * 24 + hour) * 3600000,
    meetingLabel: 'Demo session',
    meetingUrl: null
  }))).flat();
}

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
  if (tutors.length) {
    const methods = paymentMethods(env, 'live');
    return {tutors, mode: 'live', checkout: methods.length > 0, methods};
  }
  const testMethods = paymentMethods(env, 'sandbox');
  return {tutors: sampleTutors, mode: testMethods.length ? 'sandbox' : 'demo', checkout: true, methods: [...testMethods, 'demo']};
}
