interface Props {
  category: string;
}

export function AssetArtwork({ category }: Props) {
  const kind = /terrain/i.test(category) ? "terrain"
    : /conifer|broadleaf|palm|deadwood|vegetation|tree/i.test(category) ? "tree"
      : /vehicle/i.test(category) ? "vehicle"
        : /high-rise|residential|industrial|low-rise|custom|building/i.test(category) ? "building"
          : /sign/i.test(category) ? "sign" : "prop";
  return (
    <svg className={`asset-art asset-art-${kind}`} viewBox="0 0 64 52" aria-hidden="true">
      <path d="M5 35 31 23 59 35 33 48Z" fill="#131e30" opacity=".7" />
      <path d="m5 32 27-13 27 13-27 13Z" fill="#526783" />
      <path d="M5 32v4l27 13v-4Z" fill="#34455e" />
      <path d="M32 45v4l27-13v-4Z" fill="#25364f" />
      {kind === "terrain" && <>
        <path d="m7 31 10-8 8 2 10-15 12 13 10 8-25 12Z" fill="#6aab99" />
        <path d="m17 23 8 2 10-15-3 19-13 6-12-4Z" fill="#91cfac" />
        <path d="m35 10 12 13 10 8-25 12-8-4 14-10Z" fill="#438b83" />
        <path d="m30 19 5-9 6 7-6-2Z" fill="#d2e5d1" />
      </>}
      {kind === "building" && <>
        <path d="m19 15 16-8 13 6-16 8Z" fill="#c2d4e7" />
        <path d="M19 15v20l13 6V21Z" fill="#718aa9" />
        <path d="M32 21v20l16-8V13Z" fill="#405a7a" />
        {[0, 1, 2].map((row) => <g key={row}>
          <path d={`M21 ${19 + row * 5}l9 4v2l-9-4Z`} fill={row === 1 ? "#f0c689" : "#c1d9eb"} />
          <path d={`M34 ${23 + row * 5}l12-6v2l-12 6Z`} fill={row === 2 ? "#f0c689" : "#8bb9da"} />
        </g>)}
        <path d="m26 12 8-4 7 3-8 4Z" fill="#899db6" />
      </>}
      {kind === "tree" && <>
        <path d="M29 25v13l4 2 3-2V25Z" fill="#947254" />
        <path d="m17 25 5-9 10-4 10 4 6 9-4 7-12 5-12-5Z" fill="#559b82" />
        <path d="m17 25 5-9 10-4 10 4-8 7-11 5Z" fill="#99cba0" />
        <path d="m34 23 8-7 6 9-4 7-12 5Z" fill="#347765" />
      </>}
      {kind === "vehicle" && <>
        <path d="m13 29 22-11 16 7-22 12Z" fill="#8eb3cf" />
        <path d="M13 29v5l16 8v-5Z" fill="#557a9b" />
        <path d="m29 37 22-12v6L29 42Z" fill="#345573" />
        <path d="m22 24 13-7 10 5-13 7Z" fill="#b3d1e4" />
        <path d="m22 24 10 5v5l-10-5Z" fill="#648ba9" />
        <path d="m32 29 13-7v5l-13 7Z" fill="#335874" />
        <path d="m17 33 5 2v3l-5-2Zm23 1 5-3v4l-5 3Z" fill="#202d40" />
      </>}
      {kind === "sign" && <>
        <path d="M19 25v12l3 2V26Zm22-5v13l3-1V19Z" fill="#829bb5" />
        <path d="m14 17 29-13 7 4-29 14Z" fill="#9caee3" />
        <path d="m14 17 7 4v14l-7-4Z" fill="#536694" />
        <path d="m21 21 29-13v14L21 35Z" fill="#43578b" />
        <path d="m25 23 20-9v2l-20 9Zm0 5 15-7v2l-15 7Z" fill="#b7c6ff" />
      </>}
      {kind === "prop" && <>
        <path d="m16 23 24-12 10 5-24 12Z" fill="#b7a28c" />
        <path d="M16 23v11l10 5V28Z" fill="#866c5a" />
        <path d="M26 28v11l24-12V16Z" fill="#695344" />
        <path d="m20 21 10 5v11l-3 2V28l-10-5Zm16-8 10 5v11l-3 2V20l-10-5Z" fill="#d0b69a" />
      </>}
    </svg>
  );
}
