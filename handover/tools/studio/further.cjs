const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
module.exports = async (s) => {
  await s.until(() => s.all("button, a, [role]").length > 5, 60000); await s.frames(2);
  console.log(s.all("button, a, [role=button]").map((e) => (e.getAttribute("aria-label") || e.textContent).trim()).slice(0, 30).join(" | "));
  await s.click(/First Light Valley/); await s.until(".viewport[data-drawn=true]", 120000, "world");
  await s.click("Sound"); await s.sleep(300);
  await s.fill("Sound", "door"); await s.sleep(200);
  await s.click("Take it further"); await s.sleep(300); await s.shot("1-choose");
  const pick = s.all(".further__program input")[1]; pick.click(); await s.sleep(100);
  const audacity = s.all(".further__program").find((e) => /Audacity/.test(e.textContent)).querySelector("input"); audacity.click(); await s.sleep(200); await s.shot("2-audacity");
  await s.click("Get the files ready"); await s.until(() => s.$(".further__folder") || s.$("[role=alert]"), 30000, "folder"); if (!s.$(".further__folder")) { console.log("ALERT", s.$("[role=alert]").textContent); await s.shot("x"); throw new Error("no folder"); } await s.sleep(500); await s.shot("3-out");
  const folder = s.$(".further__place").textContent; console.log("folder", fs.readdirSync(folder).join(", ")); console.log(fs.readFileSync(path.join(folder, "Read me.txt"), "utf8"));
  console.log(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels,duration", "-of", "csv=p=0", path.join(folder, "door-open-1.wav")]).toString());
  // Another program really works on two of them: one saved over, one exported as FLAC. And its project lies there too.
  const f = (n) => path.join(folder, n), run = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
  run("-i", f("door-open-1.wav"), "-af", "highpass=f=120,volume=6dB,aecho=0.6:0.4:60:0.3", "-c:a", "pcm_s24le", f("x.wav")); fs.renameSync(f("x.wav"), f("door-open-1.wav"));
  run("-i", f("door-open-2.wav"), "-af", "highpass=f=120", f("door-open-2.flac")); fs.writeFileSync(f("doors.aup4"), "SQLite format 3");
  s.window.dispatchEvent(new s.window.Event("focus")); await s.until(".further__back", 20000, "back"); await s.sleep(300); await s.shot("4-back");
  const heard = => s.window.heard.length; let n = heard(); await s.click("Before"); await s.until(() => heard() > n, 15000, "before heard"); n = heard(); await s.click("After"); await s.until(() => heard() > n, 15000, "after heard"); console.log("heard", JSON.stringify(s.window.heard));
  await s.fill("Name of the new version", "Heavier door"); await s.click("Keep as a new version"); await s.until(".versions", 40000, "versions"); await s.sleep(500);
  s.$(".versions").scrollIntoView?.(); await s.shot("5-versions"); console.log(s.$(".versions").textContent, "| left in folder:", fs.readdirSync(folder).join(", "));
  await s.click(/^Use The studio/); await s.until(() => s.all(".versions__row")[0].dataset.used, 20000, "first in use"); await s.sleep(300); console.log(s.$(".versions").textContent);
  const list = await (await fetch(s.BASE + "/api/projects")).json(), world = await (await fetch(s.BASE + "/api/projects/" + list.projects[0].id)).json();
  console.log(JSON.stringify(world.preview.sound_versions, null, 1).slice(0, 1800)); console.log(JSON.stringify(world.preview.sound));
};
