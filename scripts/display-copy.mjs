// Apply the current export label to the shared summary template at bundle time.
// The sealed source, signed audit fields, and calculation functions stay byte-identical.
export function displayCopy(path, source) {
  if (path !== "worker/model.js") return source;
  const caption = "% FDRXX (Fidelity Government Cash Reserves)";
  if (!source.slice(source.indexOf("function summary(v)")).includes(caption))
    throw Error("Missing summary caption");
  return source.replace(caption, "% Short-Term Treasury Bills");
}
