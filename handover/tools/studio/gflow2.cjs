module.exports = async (s) => {
  await s.until(".game--title", 90000); await s.frames(2); await s.shot("a-title");
  await s.click(/Play/); await s.until(".game--playing"); await s.sleep(2500); await s.frames(4, 60); await s.sleep(300); await s.shot("c-play");
  // the ending: the saved place next to the goal
  await s.sleep(100); await s.key("Escape"); await s.click("Save and go to the title");
  const w = s.window, game = w.ALL_FLOORS_GAME, goal = game.preview.objects.find((o) => o.id === game.goal);
  const key = Object.keys(w.localStorage).find((k) => k.endsWith("-save")); const save = JSON.parse(w.localStorage.getItem(key));
  console.log("seconds", save.seconds, goal && goal.label);
  await s.shot("e-continue");
};
