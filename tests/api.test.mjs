import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { root, read } from "./fixture.mjs";

const json = path => JSON.parse(read(path));
const api = path => json("api/v1/" + path);
const spec = api("openapi.json");
function validate(value, schema, path) {
  if (schema.$ref) return validate(value, spec.components.schemas[schema.$ref.split("/").pop()], path);
  if (value === null && schema.nullable) return;
  const type = value === null ? "null" : Array.isArray(value) ? "array" :
    Number.isInteger(value) ? "integer" : typeof value;
  assert.equal(type, schema.type, path);
  if (schema.enum) assert.ok(schema.enum.includes(value), path);
  if (schema.pattern) assert.match(value, new RegExp(schema.pattern), path);
  if (type === "array") value.forEach((item, i) => validate(item, schema.items, path + "[" + i + "]"));
  if (type !== "object") return;
  for (const name of schema.required || []) assert.ok(Object.hasOwn(value, name), path + "." + name);
  for (const [name, item] of Object.entries(value)) {
    if (schema.properties?.[name]) validate(item, schema.properties[name], path + "." + name);
    else assert.notEqual(schema.additionalProperties, false, path + "." + name);
  }
}

test("API 全職業・全スキルの応答をOpenAPI定義とサイトの配信データに照合する", () => {
  const schema = path => spec.paths[path].get.responses[200].content["application/json"].schema;
  const source = json("data/jobs.json");
  const list = api("jobs.json");
  validate(list, schema("/jobs.json"), "jobs");
  assert.deepEqual(list.jobs, Object.keys(source).sort().map(jobId => ({jobId, name:source[jobId].name})));
  const groups = Object.fromEntries(list.jobs.map(({jobId}) => [jobId, []]));
  const skills = Object.assign({}, ...readdirSync(join(root,"data/skills"), { recursive:true }).filter(file => file.endsWith(".json")).map(file => json("data/skills/" + file)));
  const {dataVersion} = list;
  for (const skillId of Object.keys(skills).sort()) {
    const {extra, ...item} = skills[skillId];
    const actual = api("skills/" + skillId + ".json");
    validate(actual, schema("/skills/{skillId}.json"), skillId);
    assert.deepEqual(actual, {dataVersion, skillId, ...item});
    const {name,max,typeId} = item;
    for (const id of item.jobIds) groups[id].push({skillId,name,max,typeId});
  }
  for (const [jobId, skills] of Object.entries(groups)) {
    const actual = api("jobs/" + jobId + "/skills.json");
    validate(actual, schema("/jobs/{jobId}/skills.json"), jobId);
    assert.deepEqual(actual, {dataVersion, jobId, skills});
  }
});

test("API の操作は GET 限定で例と応答が一致する", () => {
  assert.equal(spec.openapi, "3.0.3");
  assert.equal(Object.keys(spec.paths).length, 3);
  for (const [path, operations] of Object.entries(spec.paths)) {
    assert.deepEqual(Object.keys(operations), ["get"]);
    let example = path.slice(1);
    for (const param of operations.get.parameters) example = example.replace("{" + param.name + "}", param.example);
    assert.deepEqual(operations.get.responses[200].content["application/json"].example, api(example));
  }
});
