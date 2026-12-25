module.exports = async (s) => {
  const T = Date.now(), say = (...a) => console.log(((Date.now() - T) / 1000).toFixed(1) + "s", ...a), rows = => s.all(".bench__part").map((e) => e.textContent);
  s.window.location.hash = `#/world/${process.env.ID}`; await s.until(() => s.$(".viewport[data-drawn=true]"), 90000, "drawn");
  await s.click("Objects"); await s.sleep(100); await s.click(s.all("[role=treeitem]").find((e) => e.getAttribute("aria-label") === "Boulder")); await s.sleep(200); await s.click("Edit");
  for (let i = 0; i < 80 && !s.$(".bench__part") && !s.$(".bench .notice"); i++) { await s.sleep(250); await s.frames(1); }
  say("parts", rows(), s.$(".bench .notice")?.textContent); await s.frames(3);
  const c = s.$(".bench__canvas"), ev = (t, x, y) => c.dispatchEvent(new s.window.PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
  say("canvas", c.width, c.height, c.clientWidth); { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 200; say("painted share", (n / (d.length / 4)).toFixed(3)); }
  ev("pointerdown", 150, 150); ev("pointerup", 150, 150); await s.sleep(100); await s.frames(2); say("picked", s.$(".bench__row[data-picked]")?.textContent);
  const color = s.all(".bench input[type=color]")[0], set = (e, v) => { Object.getOwnPropertyDescriptor(s.window.HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new s.window.Event("input", { bubbles: true })); };
  set(color, "#b3261e"); await s.sleep(50); color.dispatchEvent(new s.window.FocusEvent("focusout", { bubbles: true })); await s.sleep(50); say("undo off?", s.by(/^Undo/, ".bench button").getAttribute("aria-disabled"));
  await s.click(/^Sculpt/, ".bench button"); await s.click("Pull"); ev("pointermove", 150, 150); ev("pointerdown", 150, 150); for (let i = 1; i < 5; i++) ev("pointermove", 150 + i * 6, 150); ev("pointerup", 174, 150); await s.sleep(100); await s.frames(2);
  await s.click("Ball"); await s.sleep(50); say("ball", rows()); await s.click(/^Undo/, ".bench button"); await s.sleep(50); say("undo", rows()); await s.click(/^Redo/, ".bench button"); await s.sleep(50); say("redo", rows()); await s.frames(2);
  { const u = c.toDataURL(); require("fs").writeFileSync("/tmp/art/st/out/rock-stage.png", Buffer.from(u.split(",")[1], "base64")); }
  await s.click("Save as a new model"); await s.sleep(100); const name = s.all("dialog input[type=text]").at(-1); set(name, "Red boulder"); await s.sleep(30); await s.click(s.all("dialog").at(-1).querySelectorAll(".dialog__actions button")[1]); await s.sleep(1500); say("said", s.all(".bench .notice").map((e) => e.textContent));
  await s.click(s.all(".dialog__actions button").find((e) => e.textContent === "Save")); await s.until(() => !s.$(".bench"), 30000, "closed"); await s.sleep(300); say("closed, notice", s.doc.body.textContent.includes("The changed model is in its place."));
  const box = s.all("textarea").find((e) => e.getAttribute("aria-label") === "Change this world"); await s.fill(box, "Make the ball on this boulder dark green"); await s.sleep(60); await s.key("Enter", {}, box); await s.until(() => /ball of Boulder/.test(s.$(".prompt__answer")?.textContent ?? ""), 20000, "answer").catch(() => 0); say("chat:", s.$(".prompt__answer")?.textContent, "|", s.$("[role=alert]")?.textContent);
  await s.click("Add"); await s.sleep(800); say("card", !!s.all("button").find((b) => b.getAttribute("aria-label") === "Add Red boulder"));
};
