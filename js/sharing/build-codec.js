// v3: one byte each for the JobLv override and entry count, then positive
// Elias gamma-coded ID gaps and four-bit levels, padded with zero bits.
export function packBuild(levels, jobLimits, defaults, orderedSkills) {
  const bytes = [jobLimits[0] === defaults[0] ? 0 : jobLimits[0], 0];
  // Older links have a clear high bit. A set bit adds (job index, limit)
  // pairs before the skill bits, so the usual URL stays just as short.
  const overrides = [];
  for (let i = 1; i < jobLimits.length; i++) {
    if (jobLimits[i] !== defaults[i]) overrides.push(i, jobLimits[i]);
  }
  if (overrides.length) {
    bytes[0] |= 0x80;
    bytes.push(overrides.length / 2, ...overrides);
  }
  let bits = "";
  let previous = -1;
  orderedSkills.forEach((skill, code) => {
    const level = skill && levels[skill.id];
    if (!level) return;
    const gap = (code - previous).toString(2);
    bits += "0".repeat(gap.length - 1) + gap + level.toString(2).padStart(4, "0");
    bytes[1]++;
    previous = code;
  });
  for (let pos = 0; pos < bits.length; pos += 8) {
    bytes.push(parseInt(bits.slice(pos, pos + 8).padEnd(8, "0"), 2));
  }
  const base64 = btoa(String.fromCharCode(...bytes));
  return "3-" + base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function unpackBuild(payload, levels, orderedSkills, defaults) {
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length > 8 * orderedSkills.length + 4) return null;
  let raw;
  try {
    raw = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    return null;
  }
  if (raw.length < 2) return null;
  const count = raw.charCodeAt(1);
  if (count > orderedSkills.length) return null;
  const header = raw.charCodeAt(0);
  const jobLimits = [...defaults];
  jobLimits[0] = (header & 0x7f) || defaults[0];
  let offset = 2;
  if (header & 0x80) {
    const pairs = raw.charCodeAt(offset++);
    if (!pairs || pairs >= defaults.length || raw.length < offset + 2 * pairs) return null;
    let previousJob = 0;
    for (let i = 0; i < pairs; i++) {
      const job = raw.charCodeAt(offset++);
      if (job <= previousJob || job >= defaults.length) return null;
      jobLimits[job] = raw.charCodeAt(offset++);
      previousJob = job;
    }
  }
  const bits = Array.from(raw.slice(offset), byte => byte.charCodeAt(0).toString(2).padStart(8, "0")).join("");
  let pos = 0;
  let code = -1;
  for (let i = 0; i < count; i++) {
    const leadingOne = bits.indexOf("1", pos);
    if (leadingOne < 0) return null;
    const gapEnd = leadingOne + (leadingOne - pos) + 1;
    if (gapEnd + 4 > bits.length) return null;
    code += parseInt(bits.slice(leadingOne, gapEnd), 2);
    const level = parseInt(bits.slice(gapEnd, gapEnd + 4), 2);
    const skill = orderedSkills[code];
    if (!skill || !level) return null;
    levels[skill.id] = level;
    pos = gapEnd + 4;
  }
  if (!/^0{0,7}$/.test(bits.slice(pos))) return null;
  return { levels, jobLimits };
}
