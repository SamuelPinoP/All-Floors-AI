module.exports = async (s) => {
  await s.until(".home textarea"); s.window.location.hash = `#/world/${process.env.ID}`; await s.until(".transform"); await s.frames(2, 100);
  const now = => { const e = s.doc.activeElement; return e.tagName + ":" + (e.getAttribute("aria-label") || e.textContent.slice(0, 30)); };
  console.log("opened", now()); const box = s.$("main textarea"); box.focus(); await s.fill(box, "Add two benches"); await s.key("Enter", {}, box); await s.sleep(30); console.log("busy", now(), box.readOnly);
  await s.until(() => s.all(".prompt__you").pop()?.textContent === "Add two benches" && !box.readOnly); console.log("sent", now());
  const undo = s.doc.querySelector('[aria-label="Undo: Add two benches"]'); undo.focus(); undo.click(); await s.until(() => s.doc.querySelector('[aria-label="Redo: Add two benches"]')); console.log("undone", now());
  const tool = s.doc.querySelector('.tools [aria-label="Objects"]'); tool.focus(); tool.click(); await s.until(".objects__row"); console.log("rows in Tab", s.all(".objects__row[tabindex='0']").length, "of", s.all(".objects__row").length);
  s.$(".objects__row[tabindex='0']").focus(); await s.key("ArrowDown", {}, s.doc.activeElement); await s.sleep(50); console.log("down", now(), s.all(".objects__row[tabindex='0']").length);
  const close = s.doc.querySelector('[aria-label="Close objects"]'); close.focus(); close.click(); await s.sleep(200); console.log("closed", now());
  const plants = s.doc.querySelector('.tools [aria-label="Plants"]'); plants.focus(); plants.click(); await s.until(".swatches"); const host = s.$(".viewport-host"); host.focus(); await s.key("ArrowRight", {}, host); await s.key("+", {}, host); await s.frames(2);
  const count = async => (await (await fetch(`${s.BASE}/api/projects/${process.env.ID}`)).json()).preview.objects.length; const a = await count(); await s.key("Enter", {}, host); await s.sleep(1200); console.log("planted", a, await count(), s.$("[role=alert]")?.textContent);
  const play = s.$(".topbar > .button--main"); play.focus(); play.click(); await s.until(".viewport__hud"); console.log("playing", now()); await s.key("Escape", {}, s.doc.activeElement); await s.sleep(200); console.log("left", now());
};
