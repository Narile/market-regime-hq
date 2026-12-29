// Bind an EOD-only data provider in the single-file Worker bundle. Use the
// identical module in tests. No changes to the verification code or rules.
export function etfModule(source) {
  return `
function etfModuleWith(YahooProvider) {
${source}
  return {etfs, checkSlot, eodClock, validPrice, eodCheck};
}
const {etfs, checkSlot, eodClock, validPrice} = etfModuleWith(YahooProvider);
`;
}
