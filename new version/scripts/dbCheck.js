require("dotenv").config();
const { Sequelize } = require("sequelize");

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL не задан");
  }
  const sequelize = new Sequelize(process.env.DATABASE_URL, { dialect: "postgres", logging: false });
  await sequelize.authenticate();

  const [[lib]] = await sequelize.query(`SELECT to_regclass('public.libraries') AS reg`);
  const [[idSerialCount]] = await sequelize.query(`
    SELECT count(*)::int AS c
    FROM information_schema.columns
    WHERE table_schema = 'public' AND lower(column_name) = 'id_serial'
  `);

  console.log("libraries_table:", lib.reg);
  console.log("id_serial_columns:", idSerialCount.c);
  await sequelize.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

