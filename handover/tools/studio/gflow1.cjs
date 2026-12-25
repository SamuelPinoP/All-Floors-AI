module.exports = async (s) => {
  await s.until(".game--title", 90000); await s.frames(2); await s.shot("a-title");
  await s.click("Settings"); await s.shot("b-settings"); await s.click("Done"); await s.click("Controls"); await s.shot("b-controls"); await s.click("Done");
  await s.click(/Play/); await s.until(".game--playing"); await s.sleep(3000); await s.frames(4, 60); await s.sleep(200); await s.shot("c-play");
  await s.key("Escape"); await s.shot("d-menu");
};
