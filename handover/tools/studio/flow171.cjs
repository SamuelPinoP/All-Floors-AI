module.exports = async (s) => {
  await s.until(".home textarea");
  const send = async (text) => { const box = s.$("main textarea"); await s.fill(box, text); await s.sleep(60); await s.key("Enter", {}, box); };
  if (process.env.ID) { s.window.location.hash = `#/world/${process.env.ID}`; }
  else {
    await send(process.env.PROMPT || "A small coastal village with a river, pine trees and a few houses at sunset");
    await s.sleep(120); console.log("while:", s.$(".progress__head")?.textContent); if (process.env.SHOTS) await s.shot("progress");
    let last = "", n = 0; const t0 = Date.now();
    while (Date.now() - t0 < 60000) { await s.frames(1, 30); const now = s.$('.arrival [data-state="now"]')?.textContent || ""; if (now !== last) { console.log(Date.now() - t0, now || "(none)"); last = now; n = 0; } if (now && process.env.SHOTS && (++n === 3)) await s.shot(`arrive-${now}`); if (!now && s.$(".viewport[data-drawn=true]")) break; }
    console.log((s.window.__log || []).join("\n")); console.log("notice", s.$(".prompt__notice")?.textContent); if (process.env.SHOTS) await s.shot("arrived");
  }
  if (process.env.SHOTS) return;
  await s.until(".transform"); await s.frames(2, 100);
  for (const m of ["Add a modern building 10 feet tall with white walls.", "Add three streetlights.", "Make it dusk", "Add two benches", "Make it foggy", "Make the moon sing"]) {
    await s.until(() => !s.$("main textarea").disabled); const n = s.window.__n = (s.all(".prompt__answer").length); await send(m); await s.until(() => !s.$("main textarea").disabled && s.$(".prompt__you")?.textContent === m); await s.sleep(100); console.log(s.all(".prompt__reply").pop().textContent);
    if (m.startsWith("Add three")) { await s.frames(2); await s.shot("answer"); await s.click(s.$(".prompt__link")); await s.frames(3, 100); await s.shot("linked"); }
  }
  await s.click(s.$('button[aria-label=Conversation]')); await s.sleep(300); console.log(s.all(".prompt__turn").length, s.all("button").map((b) => b.getAttribute("aria-label")).filter((x) => /do:/.test(x)));
  for (const m of ["Make it foggy", "Add two benches"]) { await s.click(s.doc.querySelector(`[aria-label="Undo: ${m}"]`)); await s.until(`[aria-label="Redo: ${m}"]`); await s.until(() => !s.$("main textarea").disabled); }
  await s.frames(3, 100); await s.shot("undone"); console.log(s.all(".prompt__answer").map((e) => e.className.includes("undone") + " " + e.textContent), s.$("[role=alert]")?.textContent);
};
