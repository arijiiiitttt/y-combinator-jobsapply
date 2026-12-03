// Builds a tailored application draft from your profile + a job.
// Template-based (no API calls): it matches your skills against the job text.

const words = (s) => (s || '').toLowerCase().match(/[a-z0-9+#.]+/g) || [];

export function matchSkills(profile, job) {
  const hay = new Set(words(`${job.title} ${job.description} ${(job.tags || []).join(' ')}`));
  const hits = (profile.skills || []).filter((s) => words(s).every((w) => hay.has(w)));
  const misses = (profile.skills || []).filter((s) => !hits.includes(s));
  return { hits, misses };
}

export function draftApplication(profile, job) {
  const { hits } = matchSkills(profile, job);
  const lead = hits.length ? hits.slice(0, 4).join(', ') : (profile.skills || []).slice(0, 4).join(', ');
  const skillLine = hits.length
    ? `Your posting calls for work in ${hits.slice(0, 3).join(', ')}, which is where I've spent most of my time.`
    : `I work mostly in ${lead}, and I pick up new stacks fast.`;

  const subject = `${job.title} at ${job.company} — ${profile.name}`;
  const body = `Hi ${job.company} team,

I'm ${profile.name}, ${profile.headline || 'an engineer who likes shipping'}. I'm applying for the ${job.title} role${job.location ? ` (${job.location})` : ''}.

${skillLine}

${profile.pitch || '[Add 1-2 sentences about something you built and the result it had.]'}

Why ${job.company}: ${job.why || '[Write one specific sentence about their product, users or a recent launch — this is the line that gets replies.]'}

${profile.links?.length ? 'Links:\n' + profile.links.map((l) => `- ${l}`).join('\n') + '\n\n' : ''}Happy to chat whenever suits you.

${profile.name}
${profile.email || ''}${profile.phone ? ' · ' + profile.phone : ''}
`;
  return { subject, body };
}
