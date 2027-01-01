window.APP = { demo: true, shift: function shift(data, now = Date.now()) {
  const moved = now - Date.parse(data.fetchedAt);
  const built = new Date(data.fetchedAt);
  const today = new Date(now);
  const days = (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(built.getUTCFullYear(), built.getUTCMonth(), built.getUTCDate())) / 86400000;
  const later = (iso) => iso && new Date(Date.parse(iso) + moved).toISOString();
  const addDays = (date) => date && new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  return { ...data, fetchedAt: later(data.fetchedAt), tasks: data.tasks.map((t) => ({ ...t, due: addDays(t.due), updated: later(t.updated) })) };
} };
