import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {jsPDF}=require('../vendor/jspdf-2.5.2.umd.min.js');

test('bulk PDF lays multiple short conversations on a continuous page without wasting paper',async()=>{
 const source=await readFile(new URL('../performance-transcript-export.js',import.meta.url),'utf8');
 let result;
 const Pdf=function(options){const pdf=new jsPDF(options);pdf.save=()=>result=pdf;return pdf};
 const ctx={window:{jspdf:{jsPDF:Pdf}},Date,Blob,URL};
 vm.runInNewContext(source.replace('window.SteadyHandsTranscriptExport={','window.testPDF=downloadPdf;window.SteadyHandsTranscriptExport={'),ctx);
 await ctx.window.testPDF([{lead:'First',transcript:{transcript:'Hello, first call.'}},{lead:'Second',transcript:{transcript:'Hello, second call.'}}],true);
 assert.ok(result);assert.equal(result.getNumberOfPages(),1);assert.match(result.output(),/^%PDF-/);
});
