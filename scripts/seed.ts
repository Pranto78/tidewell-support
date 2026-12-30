import { db } from "../lib/db";
import { importData } from "./import-data";

const pool = db();
importData(pool)
  .catch((error) => {
    console.error("Seed failed", error.code ?? error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
