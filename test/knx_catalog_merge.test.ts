import { KnxProject, mergeManufacturerContainerXml, parseProjectHardwareXml, ZipWriter } from "../src";

const MFR = "M-00FA";
const HW = `${MFR}_H-ACT-1`;
const P1 = `${HW}_P-ACT1`;
const P2 = `${HW}_P-ACT2`;
const appId = (version: number) => `${MFR}_A-0001-${version}-ABCD`;
const h2pId = (version: number) => `${HW}_HP-0001-${version}-ABCD`;
const itemId = (version: number, product: string) => `${h2pId(version)}_CI-${product}`;

const wrap = (body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>\r\n<KNX xmlns="http://knx.org/xml/project/20">\r\n  <ManufacturerData>\r\n    <Manufacturer RefId="${MFR}">\r\n${body}\r\n    </Manufacturer>\r\n  </ManufacturerData>\r\n</KNX>`;

const translations = (entries: [refId: string, attribute: string, text: string][]) =>
  `      <Languages>\r\n        <Language Identifier="es-ES">\r\n${entries
    .map(
      ([refId, attribute, text]) =>
        `          <TranslationUnit RefId="${refId}"><TranslationElement RefId="${refId}"><Translation AttributeName="${attribute}" Text="${text}" /></TranslationElement></TranslationUnit>`,
    )
    .join("\r\n")}\r\n        </Language>\r\n      </Languages>`;

interface Fixture {
  version: number;
  /** Product id -> English and Spanish names */
  products: [id: string, text: string, translated: string][];
}

const hardwareXml = ({ version, products }: Fixture) =>
  wrap(
    `      <Hardware>
        <Hardware Id="${HW}" Name="Actuator v${version}" SerialNumber="ACT" VersionNumber="1">
          <Products>
${products
  .map(
    ([id, text]) =>
      `            <Product Id="${id}" Text="${text}" OrderNumber="${text}-REF" DefaultLanguage="en-US" Hash="h${version}"><Attributes><Attribute Name="note" Value="a > b" /></Attributes></Product>`,
  )
  .join("\n")}
          </Products>
          <Hardware2Programs>
            <Hardware2Program Id="${h2pId(version)}" MediumTypes="MT-0">
              <ApplicationProgramRef RefId="${appId(version)}" />
            </Hardware2Program>
          </Hardware2Programs>
        </Hardware>
      </Hardware>
${translations(products.map(([id, , text]) => [id, "Text", text]))}`.replace(/\r?\n/g, "\r\n"),
  );

const catalogXml = ({ version, products }: Fixture) =>
  wrap(
    `      <Catalog>
        <CatalogSection Id="${MFR}_CS-1" Name="Outputs" Number="1">
          <CatalogSection Id="${MFR}_CS-1-1" Name="Binary" Number="1">
${products
  .map(
    ([id, text]) =>
      `            <CatalogItem Id="${itemId(version, id)}" Name="${text}" Number="1" ProductRefId="${id}" Hardware2ProgramRefId="${h2pId(version)}" />`,
  )
  .join("\n")}
          </CatalogSection>
        </CatalogSection>
      </Catalog>`.replace(/\r?\n/g, "\r\n"),
  );

const knxprod = (fixture: Fixture): Buffer => {
  const writer = new ZipWriter();
  writer.addBuffer(`${MFR}/Hardware.xml`, Buffer.from(hardwareXml(fixture)));
  writer.addBuffer(`${MFR}/Catalog.xml`, Buffer.from(catalogXml(fixture)));
  writer.addBuffer(`${MFR}/${appId(fixture.version)}.xml`, Buffer.from(wrap("")));
  return writer.toBuffer();
};

const V1: Fixture = { version: 10, products: [[P1, "Actuator", "Actuador"]] };
const V2: Fixture = {
  version: 11,
  products: [
    [P1, "Actuator renamed", "Actuador renombrado"],
    [P2, "Actuator DIN", "Actuador DIN"],
  ],
};

const reopen = (project: KnxProject) =>
  KnxProject.fromBuffer(project.toKnxProjBuffer(), { language: "es-ES" } as Parameters<
    typeof KnxProject.fromBuffer
  >[1]);

describe("importKnxProd: catalog of a device the project already has", () => {
  test("links a newer application version without touching what was there", () => {
    const project = KnxProject.create({ name: "Demo" });
    project.importKnxProd(knxprod(V1), "es-ES");
    const before = project.getCatalog(MFR)!.hardware[0];

    const result = project.importKnxProd(knxprod(V2), "es-ES");
    expect(result).toMatchObject({ hardwareCount: 0, productCount: 1, mergedIntoExistingManufacturer: true });

    for (const current of [project, reopen(project)]) {
      const hardware = current.getCatalog(MFR)!.hardware;
      expect(hardware).toHaveLength(1);
      expect(hardware[0].name).toBe("Actuator v10");
      expect(hardware[0].products[0]).toEqual(before.products[0]);
      expect(hardware[0].products.map(({ id, text }) => [id, text])).toEqual([
        [P1, "Actuador"],
        [P2, "Actuador DIN"],
      ]);
      expect(hardware[0].hardware2Programs.map((h2p) => [h2p.id, h2p.applicationProgramRefIds])).toEqual([
        [h2pId(10), [appId(10)]],
        [h2pId(11), [appId(11)]],
      ]);
    }
  });

  test("a device keeps the application version it was created with, before and after reopening", () => {
    const project = KnxProject.create({ name: "Demo" });
    project.importKnxProd(knxprod(V1));
    project.addDevice("1.1", { address: 1, name: "old", productRefId: P1, hardware2ProgramRefId: h2pId(10) });
    project.importKnxProd(knxprod(V2));
    project.addDevice("1.1", { address: 2, name: "new", productRefId: P1, hardware2ProgramRefId: h2pId(11) });

    for (const current of [project, reopen(project)]) {
      expect(current.getDevices().map((d) => [d.name, d.applicationProgramRefId])).toEqual([
        ["old", appId(10)],
        ["new", appId(11)],
      ]);
    }
  });

  test("adds the new items to a catalog section shared by both files", () => {
    const project = KnxProject.create({ name: "Demo" });
    project.importKnxProd(knxprod(V1));
    project.importKnxProd(knxprod(V2));

    for (const current of [project, reopen(project)]) {
      const sections = current.getCatalog(MFR)!.catalogSections;
      expect(sections).toHaveLength(1);
      expect(sections[0].sections).toHaveLength(1);
      expect(sections[0].sections[0].items.map(({ id }) => id)).toEqual([
        itemId(10, P1),
        itemId(11, P1),
        itemId(11, P2),
      ]);
    }
  });

  test("importing the same file twice adds nothing", () => {
    const project = KnxProject.create({ name: "Demo" });
    project.importKnxProd(knxprod(V1));
    const before = project.getCatalog(MFR)!;
    expect(project.importKnxProd(knxprod(V1))).toMatchObject({ hardwareCount: 0, productCount: 0 });
    expect(project.getCatalog(MFR)!.hardware).toEqual(before.hardware);
    expect(project.getCatalog(MFR)!.catalogSections).toEqual(before.catalogSections);
  });
});

describe("mergeManufacturerContainerXml", () => {
  const merge = (existing: string, incoming: string) =>
    mergeManufacturerContainerXml(existing, incoming, "Hardware", "Hardware");

  test("only inserts: removing the added elements gives back the original text", () => {
    const existing = hardwareXml(V1);
    const merged = merge(existing, hardwareXml(V2));
    let position = 0;
    for (const line of existing.split("\r\n")) {
      const found = merged.indexOf(line, position);
      expect(found).toBeGreaterThanOrEqual(position);
      position = found + line.length;
    }
    expect(merged).not.toContain("Actuator renamed");
    expect(merge(merged, hardwareXml(V2))).toBe(merged);
    expect(merge(existing, existing)).toBe(existing);
  });

  test("completes empty and missing containers respecting the schema order", () => {
    const program = `<Hardware2Program Id="${h2pId(10)}"/>`;
    const existing = wrap(
      `<Hardware><Hardware Id="${HW}"><Hardware2Programs>${program}</Hardware2Programs></Hardware><Hardware Id="X"/></Hardware><Languages />`,
    );
    const merged = merge(existing, hardwareXml(V2));
    expect(merged.indexOf("<Products>")).toBeLessThan(merged.indexOf("<Hardware2Programs>"));
    expect(merged).toMatch(/<Languages>[\s\S]*Actuador DIN[\s\S]*<\/Languages>/);
    expect(parseProjectHardwareXml(merged, MFR).map(({ id, products }) => [id, products.length])).toEqual([
      [HW, 2],
      ["X", 0],
    ]);

    const emptyContainer = merge(wrap("<Hardware />"), hardwareXml(V1));
    expect(parseProjectHardwareXml(emptyContainer, MFR, "es-ES")[0].products[0].text).toBe("Actuador");
  });

  test("ignores tags inside comments and tolerates '>' inside attribute values", () => {
    const existing = hardwareXml(V1).replace(
      `<Products>`,
      `<Products><!-- <Product Id="${P2}"></Hardware> --><Product Id="other" Text="a > b" />`,
    );
    const [hardware] = parseProjectHardwareXml(merge(existing, hardwareXml(V2)), MFR);
    expect(hardware.products.map(({ id }) => id)).toEqual(["other", P1, P2]);
    expect(hardware.hardware2Programs).toHaveLength(2);
  });
});
