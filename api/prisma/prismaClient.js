import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { auditSqlCommenter } from "../src/utils/auditContext.js";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const adapter = new PrismaPg(pool);
// Every query carries the current audit actor as a SQL comment, read by the audit trigger.
const prisma = new PrismaClient({ adapter, comments: [auditSqlCommenter] });

export default prisma;
