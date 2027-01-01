import test from "node:test";
import assert from "node:assert/strict";
import {createQuantRejectedEntry,isQuantAdminAuthorized,normalizeQuantFingerprint,trimRejectedEntries} from "../lib/quantQualityLogger.ts";
test("rejected entries preserve failure metadata",()=>{const e=createQuantRejectedEntry({question:" A sample? ",failureStage:"verification",reason:"Answer mismatch",topic:"Percentages",provider:"Gemini",model:"gemini-flash",timestamp:"2027-01-01T00:00:00.000Z"});assert.equal(e.failureStage,"verification");assert.equal(e.reason,"Answer mismatch");assert.equal(e.topic,"Percentages");assert.equal(e.provider,"Gemini");assert.equal(e.model,"gemini-flash");assert.equal(e.timestamp,"2027-01-01T00:00:00.000Z");assert.equal(e.fingerprint,"a sample");});
test("fingerprint normalizes punctuation and whitespace",()=>assert.equal(normalizeQuantFingerprint(" A—B  C! "),"a b c"));
test("rejected log is capped",()=>{assert.deepEqual(trimRejectedEntries([1,2,3,4],2),[1,2]);assert.equal(trimRejectedEntries([1,2],5000).length,2);});
test("admin secret comparison is strict",()=>{assert.equal(isQuantAdminAuthorized("secret","secret"),true);assert.equal(isQuantAdminAuthorized("wrong","secret"),false);assert.equal(isQuantAdminAuthorized(null,"secret"),false);});
