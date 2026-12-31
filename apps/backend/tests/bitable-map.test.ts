import { describe, expect, it } from "vitest";
import { combineSchedule } from "../src/services/lark/bitable-fields.js";
import { mapContentMasterRecords } from "../src/services/lark/bitable-map.js";
import { parseDataRow } from "../src/services/spreadsheet/row-parser.js";

describe("Content Master mapping", () => {
  it("combines DD/MM/YYYY publish date with 12-hour time", () => {
    expect(
      combineSchedule({
        dateValue: "03/03/2026",
        timeValue: "6:30pm",
        timezone: "Asia/Ho_Chi_Minh",
      }),
    ).toBe("2026-03-03 18:30");
  });

  it("maps Done content rows and prefers Media File over Media Link", () => {
    const grid = mapContentMasterRecords({
      tableId: "tblgOB0mALvuh6Bp",
      timezone: "Asia/Ho_Chi_Minh",
      fieldIds: { "Media File": "fldImage1" },
      larkAccount: { openId: "ou_owner", name: "Page Owner" },
      accessiblePageNames: ["Sunflowerly"],
      records: [
        {
          recordId: "recImg1",
          fields: {
            "Content ID": "PST001_mar26",
            Text: "If you could hold onto joy",
            Format: "Img",
            "Page Name": "Sunflowerly",
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
            Status: "Done content",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Media File": [
              {
                file_token: "boxcnImageToken1",
                name: "memory.jpg",
                type: "image/jpeg",
              },
            ],
            "Media Link": "https://drive.google.com/file/d/abc123/view",
          },
        },
        {
          recordId: "recSkip",
          fields: {
            "Content ID": "PST002_mar26",
            Text: "Not ready",
            Status: "Draft",
            "Page Name": "Sunflowerly",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
          },
        },
        {
          recordId: "recVid1",
          fields: {
            "Content ID": "PST004_mar26",
            Text: "A beautiful reminder",
            Format: "Vid",
            "Page Name": "Sunflowerly",
            Status: "Done content",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Publish Date": "12/03/2026",
            "Publish Time": "3:30pm",
            "Media File": [
              {
                file_token: "boxcnVideoToken1",
                name: "clip.mp4",
                type: "video/mp4",
              },
            ],
          },
        },
      ],
    });

    expect(grid).toHaveLength(3);
    expect(grid[1]?.[0]).toBe("PST001_mar26");
    expect(grid[1]?.[1]).toBe("Sunflowerly");
    expect(grid[1]?.[2]).toBe("If you could hold onto joy");
    expect(grid[1]?.[3]).toContain("lark-media:boxcnImageToken1");
    expect(grid[1]?.[4]).toBe("2026-03-03 18:30");

    const parsed = parseDataRow(grid[1] ?? [], 2, "Asia/Ho_Chi_Minh");
    expect(parsed).not.toBe("empty");
    if (parsed !== "empty") {
      expect(parsed.postKey).toBe("PST001_mar26");
      expect(parsed.targetPageName).toBe("Sunflowerly");
      expect(parsed.scheduledAt).toBe("2026-03-03T11:30:00.000Z");
      expect(parsed.imageUrl).toContain("lark-media:");
    }

    expect(grid[2]?.[3]).toContain("lark-media:boxcnVideoToken1");
    const videoRow = parseDataRow(grid[2] ?? [], 3, "Asia/Ho_Chi_Minh");
    expect(videoRow).not.toBe("empty");
    if (videoRow !== "empty") {
      expect(videoRow.imageUrl).toContain("lark-media:boxcnVideoToken1");
    }
  });

  it("ignores Format and still imports a text post marked Vid", () => {
    const grid = mapContentMasterRecords({
      tableId: "tblgOB0mALvuh6Bp",
      timezone: "Asia/Ho_Chi_Minh",
      larkAccount: { openId: "ou_owner", name: "Page Owner" },
      accessiblePageNames: ["Sunflowerly"],
      records: [
        {
          recordId: "recTextVid",
          fields: {
            Text: "Text only despite Format",
            Format: "Vid",
            "Page Name": "Sunflowerly",
            Status: "Done content",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
          },
        },
      ],
    });

    expect(grid[1]?.[2]).toBe("Text only despite Format");
    expect(grid[1]?.[3]).toBe("");
    const parsed = parseDataRow(grid[1] ?? [], 2, "Asia/Ho_Chi_Minh");
    expect(parsed).not.toBe("empty");
  });

  it("uses Media Link when Media File is empty and rejects inaccessible pages", () => {
    const grid = mapContentMasterRecords({
      tableId: "tblgOB0mALvuh6Bp",
      timezone: "Asia/Ho_Chi_Minh",
      larkAccount: { openId: "ou_owner", name: "Page Owner" },
      accessiblePageNames: ["Sunflowerly"],
      records: [
        {
          recordId: "recLink",
          fields: {
            Text: "Caption from link",
            Format: "Img",
            "Page Name": "Sunflowerly",
            Status: "Done content",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
            "Media Link": "https://drive.google.com/file/d/abc123/view",
          },
        },
        {
          recordId: "recVideoLink",
          fields: {
            Text: "Caption from video link",
            "Page Name": "Sunflowerly",
            Status: "Done content",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
            "Media Link": "https://cdn.example.com/clip.mp4",
          },
        },
        {
          recordId: "recOtherPage",
          fields: {
            Text: "Wrong page",
            Format: "Img",
            "Page Name": "Other Page",
            Status: "Done content",
            "Page Owner": [{ id: "ou_owner", name: "Page Owner" }],
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
          },
        },
      ],
    });

    expect(grid[1]?.[3]).toBe("https://drive.google.com/uc?export=download&id=abc123");
    expect(grid[2]?.[3]).toBe("https://cdn.example.com/clip.mp4");
    const videoLink = parseDataRow(grid[2] ?? [], 3, "Asia/Ho_Chi_Minh");
    expect(videoLink).not.toBe("empty");
    expect(() => parseDataRow(grid[3] ?? [], 4, "Asia/Ho_Chi_Minh")).toThrow(/accessible Pages/);
  });

  it("reads lookup Page Owner and Page Name values from Lark formula wrappers", () => {
    const grid = mapContentMasterRecords({
      tableId: "tblgOB0mALvuh6Bp",
      timezone: "Asia/Ho_Chi_Minh",
      larkAccount: { openId: "ou_owner", name: "Vũ Khánh Linh" },
      accessiblePageNames: ["Mickey Magic"],
      records: [
        {
          recordId: "recLookup",
          fields: {
            Text: "Lookup row",
            Status: "Done content",
            "Page Name": {
              type: "single_option",
              value: ["opthaJYW2Z"],
              value_extra: { options: [{ id: "opthaJYW2Z", name: "Mickey Magic" }] },
            },
            "Page Owner": {
              type: "person",
              value: {
                users: [{ id: "ou_owner", name: "Vũ Khánh Linh", email: "owner@example.com" }],
              },
            },
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
          },
        },
        {
          recordId: "recOtherOwner",
          fields: {
            Text: "Other owner",
            Status: "Done content",
            "Page Name": {
              type: "single_option",
              value: ["optOther"],
              value_extra: { options: [{ id: "optOther", name: "Woof Society" }] },
            },
            "Page Owner": {
              users: [{ id: "ou_other", name: "Hồng Nhung", enName: "Hồng Nhung" }],
            },
            "Publish Date": "03/03/2026",
            "Publish Time": "6:30pm",
          },
        },
      ],
    });

    expect(grid[1]?.[1]).toBe("Mickey Magic");
    expect(grid[1]?.[11]).toBe("");
    expect(grid[2]?.[1]).toBe("Woof Society");
    expect(grid[2]?.[11]).toMatch(/Hồng Nhung/);
    expect(grid[2]?.[11]).toMatch(/Vũ Khánh Linh/);
  });
});
