import fs from "node:fs";

const gdpPayload = JSON.parse(fs.readFileSync(new URL("./worldbank_gdp_2024.json", import.meta.url), "utf8"));
const countryPayload = JSON.parse(fs.readFileSync(new URL("./worldbank_countries.json", import.meta.url), "utf8"));

const countries = countryPayload[1];
const countryMeta = new Map(countries.map((country) => [country.id, country]));

const rows = gdpPayload[1]
  .map((row) => {
    const meta = countryMeta.get(row.countryiso3code);
    const isAggregate = meta?.region?.id === "NA" || !meta;
    return {
      name: row.country.value,
      iso3: row.countryiso3code || row.country.id,
      wbId: row.country.id,
      year: Number(row.date),
      gdp: row.value,
      region: meta?.region?.value || "Aggregate",
      income: meta?.incomeLevel?.value || "Aggregate",
      isAggregate,
    };
  })
  .filter((row) => row.gdp !== null && row.gdp > 0)
  .sort((a, b) => b.gdp - a.gdp);

const economies = rows.filter((row) => !row.isAggregate);
const aggregates = rows.filter((row) => row.isAggregate);

const output = `window.ECONOMY_DATA = ${JSON.stringify(
  {
    metadata: {
      indicator: "NY.GDP.MKTP.CD",
      label: "GDP (current US$)",
      year: 2024,
      worldBankLastUpdated: gdpPayload[0].lastupdated,
      generatedAt: new Date().toISOString().slice(0, 10),
      source: "World Bank World Development Indicators",
    },
    economies,
    aggregates,
  },
  null,
  2,
)};\n`;

fs.writeFileSync(new URL("./data.js", import.meta.url), output);
