module.exports = async (s) => {
  await s.until(".viewport__tools"); await s.frames(3); await s.sleep(500); await s.shot("a-studio");
  await s.click("Projects and objects"); await s.click("Inspector and chat"); 
  await s.shot("b-chat");
  for (const t of ["World", "Terrain", "Checks", "AI", "Steps", "History"]) { await s.click(t, "[role=tab]"); if (["World","Terrain","Checks"].includes(t)) await s.shot("c-" + t.toLowerCase()); }
  await s.click("Projects and objects"); await s.shot("d-rail");
  await s.click("Asset library"); await s.sleep(1500); await s.shot("e-library");
  for (const [t, n] of [["Terrain material", "material"], ["Plants and wind", "plants"], ["Water", "water"], ["Sky", "sky"], ["Scene objects", "objects"]]) { await s.click(t, "[role=tab]"); await s.shot("e-" + n); }
};
