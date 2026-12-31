// Bind an EOD-only data provider in the single-file Worker bundle. Use the
// identical module in tests. No changes to the verification code or rules.
export function etfModule(source) {
  return `
function etfModuleWith(YahooProvider, provenanceHook, fetch = (...args)=>globalThis.fetch(...args)) {
${source}
  // Decorate the return value before the existing single conditional write.
  // The frozen comparator, quota claims and verification rules stay identical.
  if (provenanceHook) {
    const compare = reconcileClose;
    reconcileClose = async (...args) => provenanceHook(await compare(...args));
  }
  return {etfs, checkSlot, eodClock, validPrice, eodCheck};
}
const {etfs, checkSlot, eodClock, validPrice} = etfModuleWith(YahooProvider);
`;
}
