'use client';
import type {TranslatedBubble} from '@/lib/translationOverlay';
import {useRef,useState} from 'react';
import {useDismissable} from '@/hooks/useDismissable';
export interface SavedSizeAction {scope:'point'|'page'|'book';pageUrl?:string;pointIndex?:number;returnToAuto?:boolean}
export function SavedTextSizeControls({pageUrl,points,busy,onResize}:{pageUrl?:string;points:TranslatedBubble[];busy:boolean;onResize:(options:SavedSizeAction)=>Promise<number>}) {
  const [isOpen,setIsOpen]=useState(false);
  const [selected,setSelected]=useState('');
  const [running,setRunning]=useState(false);
  const [message,setMessage]=useState('');
  const containerRef=useRef<HTMLDivElement>(null);
  useDismissable(isOpen,()=>setIsOpen(false),containerRef);
  const disabled=busy||running||!pageUrl;
  const hasPoint=selected!==''&&!!points[Number(selected)]&&!points[Number(selected)].deleted;
  const run=async(options:SavedSizeAction)=>{
    if(disabled)return;
    setRunning(true);
    try {const count=await onResize(options);setMessage(count?`ปรับแล้ว ${count} จุด · ขนาดที่ตั้งเองคงไว้จนเลือกกลับเป็น Auto`:'ไม่มีจุดที่ปรับได้ · เลือกจุดเพื่อกลับเป็น Auto');}
    catch {setMessage('ปรับขนาดไม่สำเร็จ กรุณาลองอีกครั้ง');}
    finally {setRunning(false);}
  };
  const cls='h-7.5 px-2.5 rounded-md border border-border bg-background text-xs font-medium text-foreground hover:bg-surface-hover transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed';
  return <div ref={containerRef} className="relative text-xs">
    <button type="button" aria-expanded={isOpen} aria-label="ขนาดข้อความ" title="ปรับขนาดข้อความเทียบต้นฉบับ" onClick={()=>setIsOpen(prev=>!prev)} className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-medium text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">ขนาดข้อความ</button>
    <div className={`absolute right-0 top-full z-50 mt-1.5 p-3 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border border-border bg-surface shadow-lg flex flex-col gap-2${isOpen?'':' hidden'}`}>
      <p className="text-muted">เทียบขนาดกับต้นฉบับ · จุดที่ตั้งขนาดเองจะไม่ถูกทับ</p>
      <select aria-label="เลือกจุดปรับขนาด" value={selected} onChange={e=>setSelected(e.target.value)} disabled={disabled} className="bg-background border border-border rounded-md p-2 text-foreground">
        <option value="">เลือกจุด…</option>
        {points.map((point,index)=>point.deleted?null:<option key={index} value={index}>#{index+1} {(point.t||point.translated||point.original_text||`จุดที่ ${index+1}`).slice(0,32)} · {point.sourceSizing?.mode==='manual'?'ตั้งเอง':point.sourceSizing?.status==='matched'?'Auto':'ยังไม่ได้เทียบ'}</option>)}
      </select>
      <button type="button" className={cls} disabled={disabled||!hasPoint} onClick={()=>void run({scope:'point',pageUrl,pointIndex:Number(selected)})}>เทียบขนาดจุดที่เลือก</button>
      <button type="button" className={cls} disabled={disabled||!hasPoint} onClick={()=>void run({scope:'point',pageUrl,pointIndex:Number(selected),returnToAuto:true})}>กลับเป็น Auto จุดที่เลือก</button>
      <div className="flex gap-2"><button type="button" className={`flex-1 ${cls}`} disabled={disabled} onClick={()=>void run({scope:'page',pageUrl})}>เทียบขนาดหน้านี้</button><button type="button" className={`flex-1 ${cls}`} disabled={disabled} onClick={()=>void run({scope:'book'})}>เทียบขนาดทั้งเล่ม</button></div>
      {message && <p role="status" className="text-muted">{message}</p>}
    </div>
  </div>;
}
