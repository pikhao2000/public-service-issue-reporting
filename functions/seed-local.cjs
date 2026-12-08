// These requests go exclusively to the Firestore emulator on this computer.
const base = "http://127.0.0.1:8085/v1/projects/fypdemo-7745f/databases/(default)/documents";
const council = {authorityName: "Majlis Perbandaran Sepang", isActive: true};
const directory = {
  "categories/infrastructure": {categoryName: "Infrastructure", isActive: true},
  "categories/sanitation": {categoryName: "Sanitation", isActive: true},
  "publicAuthorities/sepang": council,
  "authorities/sepang": {...council, complaintEmail: "test@example.invalid"},
};

async function seed() {
  for (const [path, record] of Object.entries(directory)) {
    const fields = Object.fromEntries(Object.entries(record).map(([key, value]) =>
      [key, typeof value === "boolean" ? {booleanValue: value} : {stringValue: value}]));
    const response = await fetch(base + "/" + path, {
      method: "PATCH",
      headers: {Authorization: "Bearer owner", "Content-Type": "application/json"},
      body: JSON.stringify({fields}),
    });
    if (!response.ok) throw new Error(await response.text());
  }
  console.log("The local reporting categories and Sepang council are ready.");
}

seed().catch(error => {
  console.error("Start the Firebase emulators before loading the directory.", error.message);
  process.exitCode = 1;
});
