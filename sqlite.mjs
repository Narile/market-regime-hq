export function adapter(db) {
  const DB = {
    batch(queries) {
      db.exec("BEGIN");
      try {
        const out = queries.map((q) => q.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    prepare(sql) {
      const q = db.prepare(sql);
      let args = [];
      return {
        bind(...v) {
          args = v;
          return this;
        },
        first() {
          return q.get(...args);
        },
        all() {
          return { results: q.all(...args) };
        },
        run() {
          return { meta: q.run(...args) };
        },
      };
    },
  };
  return DB;
}
