import { readFileSync } from "node:fs";
import path from "node:path";
import db from "./db";

const schema = readFileSync(path.join(process.cwd(), "server", "schema.sql"), "utf8");
db.exec(schema);
console.log("Lime Wheels SQLite schema is ready.");
db.close();
