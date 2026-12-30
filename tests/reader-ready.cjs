// The offline fixture can finish its first refresh after networkidle.
// Wait for the rendered page before injecting a fault into that page.
module.exports = async function readerReady(p) {
  await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve, reject) => {
      const root = document.querySelector("#reader");
      const changes = new MutationObserver(reset);
      const limit = setTimeout(() => {
        changes.disconnect();
        clearTimeout(quiet);
        reject(Error("Reader did not settle"));
      }, 15000);
      let quiet;
      function reset() {
        clearTimeout(quiet);
        quiet = setTimeout(() => {
          changes.disconnect();
          clearTimeout(limit);
          resolve();
        }, 1800);
      }
      changes.observe(root, { childList: true });
      reset();
    });
  });
};
