module.exports = async (s) => {
  const say = (...a) => console.log(((Date.now() - T) / 1000).toFixed(1) + "s", ...a), T = Date.now();
  s.window.location.hash = `#/world/${process.env.ID}`;
  await s.until(() => s.$(".viewport[data-drawn=true]"), 90000, "drawn"); say("drawn");
  await s.click("Objects"); await s.sleep(100);
  const row = s.all("[role=treeitem]").find((e) => e.getAttribute("aria-label") === process.env.THING); say("rows", s.all("[role=treeitem]").map((e) => e.getAttribute("aria-label")).slice(0, 8));
  await s.click(row); await s.sleep(200); await s.frames(1); await s.click("Edit"); await s.sleep(300);
  for (let i = 0; i < 60 && !s.$(".bench__part") && !s.$(".bench .notice"); i++) { await s.sleep(250); await s.frames(1); } if (!s.$(".bench__part")) { say("bench:", s.$(".bench")?.textContent, "dialogs", s.all("dialog").length, "row", row.getAttribute("aria-selected"), s.problems.slice(0, 4)); await s.shot("stuck"); return; } say("parts", s.all(".bench__part").map((e) => e.textContent)); await s.frames(2); await s.shot("open");
  const pick = async (n) => { await s.click(s.all(".bench__part").find((e) => e.textContent === n)); await s.sleep(60); await s.frames(1); };
  await pick("Door FL"); await s.fill("Color", "#b3261e"); (s.all(".bench input[type=color]")[0]).dispatchEvent(new s.window.FocusEvent("focusout", { bubbles: true })); await s.sleep(100);
  await s.click("Turn (E)" in {} ? "" : /^Turn/); await s.fill("Turn (°) Y", "-52"); s.all("input").find((e) => e.getAttribute("aria-label") === "Turn (°) Y").dispatchEvent(new s.window.FocusEvent("focusout", { bubbles: true })); await s.sleep(150); await s.frames(2); await s.shot("door");
  await pick("Bonnet"); await s.fill("Color", "#121316"); s.all(".bench input[type=color]")[0].dispatchEvent(new s.window.FocusEvent("focusout", { bubbles: true })); await s.sleep(100); await s.click(/^Sculpt/); await s.sleep(100); await s.frames(2); await s.shot("sculpt");
  say("steps undone?", s.by(/^Undo/, ".bench button").getAttribute("aria-disabled"));
  await s.click(s.all(".dialog__actions button").find((e) => e.textContent === "Save")); await s.until(() => !s.$(".bench"), 60000, "closed"); say("saved"); await s.sleep(500); await s.frames(3); await s.sleep(500); await s.frames(2); await s.shot("world");
  say("notice", s.doc.body.textContent.includes("The changed model is in its place."));
  const box = s.$("textarea"); await s.fill(box, "Make the wheels of this car gold"); await s.sleep(60); await s.key("Enter", {}, box); await s.until(/I made the 4 wheels/, 60000, "answer"); say("chat", s.$(".prompt__answer")?.textContent); await s.frames(3); await s.sleep(400); await s.frames(2); await s.shot("chat");
};
