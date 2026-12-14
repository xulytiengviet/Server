import {test} from 'node:test';
import assert from 'node:assert/strict';
import I from '../public/voice/src/speech-ir.js';
test('server shared IR: preserve both source kinds',()=>{for(const kind of ['cqn','cvnss']){const text='Tiếng Việt! a\u0301';const ir=I.g2p(text,kind);assert.deepEqual(I.p2g(ir).source,{kind,text});assert.deepEqual(I.fromWav(I.toWav(ir)).source,{kind,text});}});
test('reject invalid source',()=>assert.throws(()=>I.pack('\ud800')));
