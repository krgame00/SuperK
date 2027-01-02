'use client';
import type {TranslatedBubble} from '@/lib/translationOverlay';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useDismissable} from '@/hooks/useDismissable';
import {computeAnchoredPortalPosition} from '@/lib/workspace/portalMenuPosition';
export interface SavedSizeAction {scope:'point'|'page'|'book';pageUrl?:string;pointIndex?:number;returnToAuto?:boolean}
export function SavedTextSizeControls({pageUrl,points,busy,onResize}:{pageUrl?:string;points:TranslatedBubble[];busy:boolean;onResize:(options:SavedSizeAction)=>Promise<number>}) {
  const [isOpen,setIsOpen]=useState(false);
  const [selected,setSelected]=useState('');
  const [running,setRunning]=useState(false);
  const [message,setMessage]=useState('');
  const [pos,setPos]=useState<{top:number;right:number}|null>(null);
  const containerRef=useRef<HTMLDivElement>(null);
  const triggerRef=useRef<HTMLButtonElement>(null);
  const popoverRef=useRef<HTMLDivElement>(null);
  const selectRef=useRef<HTMLSelectElement>(null);
  const prevOpenRef=useRef(false);
  const disabled=busy||running||!pageUrl;
  useDismissable(isOpen,()=>setIsOpen(false),containerRef,popoverRef,triggerRef);
  const updatePos=useCallback(()=>{
    const trigger=triggerRef.current;
    if(!trigger||typeof window==='undefined')return;
    const rect=trigger.getBoundingClientRect();
    const panelWidth=popoverRef.current?.getBoundingClientRect().width||320;
    setPos(computeAnchoredPortalPosition(rect,window.innerWidth,window.innerHeight,panelWidth));
  },[]);
  useLayoutEffect(()=>{
    if(!isOpen)return;
    updatePos();
    window.addEventListener('resize',updatePos);
    window.addEventListener('scroll',updatePos,true);
    return()=>{
      window.removeEventListener('resize',updatePos);
      window.removeEventListener('scroll',updatePos,true);
    };
  },[isOpen,updatePos]);
  useEffect(()=>{
    if(isOpen&&!prevOpenRef.current){
      if(selectRef.current&&!selectRef.current.disabled){
        selectRef.current.focus();
      }else{
        popoverRef.current?.focus();
      }
    }
    prevOpenRef.current=isOpen;
  },[isOpen]);
  const hasPoint=selected!==''&&!!points[Number(selected)]&&!points[Number(selected)].deleted;
  const run=async(options:SavedSizeAction)=>{
    if(disabled)return;
    setRunning(true);
    try {const count=await onResize(options);setMessage(count?`ปรับแล้ว ${count} จุด · ขนาดที่ตั้งเองคงไว้จนเลือกกลับเป็น Auto`:'ไม่มีจุดที่ปรับได้ · เลือกจุดเพื่อกลับเป็น Auto');}
    catch {setMessage('ปรับขนาดไม่สำเร็จ กรุณาลองอีกครั้ง');}
    finally {setRunning(false);}
  };
  const cls='h-7.5 px-2.5 rounded-md border border-border bg-background text-xs font-medium text-foreground hover:bg-surface-hover transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed';
  const popoverNode=isOpen?(
    <div
      ref={popoverRef}
      tabIndex={-1}
      style={{top:`${pos?.top??54}px`,right:`${pos?.right??16}px`}}
      className="fixed z-[110] p-3 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto [scrollbar-width:thin] rounded-lg border border-border bg-surface shadow-lg flex flex-col gap-2 text-xs"
    >
      <p className="text-muted">เทียบขนาดกับต้นฉบับ · จุดที่ตั้งขนาดเองจะไม่ถูกทับ</p>
      <select ref={selectRef} aria-label="เลือกจุดปรับขนาด" value={selected} onChange={e=>setSelected(e.target.value)} disabled={disabled} className="bg-background border border-border rounded-md p-2 text-foreground">
        <option value="">เลือกจุด…</option>
        {points.map((point,index)=>point.deleted?null:<option key={index} value={index}>#{index+1} {(point.t||point.translated||point.original_text||`จุดที่ ${index+1}`).slice(0,32)} · {point.sourceSizing?.mode==='manual'?'ตั้งเอง':point.sourceSizing?.status==='matched'?'Auto':'ยังไม่ได้เทียบ'}</option>)}
      </select>
      <button type="button" className={cls} disabled={disabled||!hasPoint} onClick={()=>void run({scope:'point',pageUrl,pointIndex:Number(selected)})}>เทียบขนาดจุดที่เลือก</button>
      <button type="button" className={cls} disabled={disabled||!hasPoint} onClick={()=>void run({scope:'point',pageUrl,pointIndex:Number(selected),returnToAuto:true})}>กลับเป็น Auto จุดที่เลือก</button>
      <div className="flex gap-2"><button type="button" className={`flex-1 ${cls}`} disabled={disabled} onClick={()=>void run({scope:'page',pageUrl})}>เทียบขนาดหน้านี้</button><button type="button" className={`flex-1 ${cls}`} disabled={disabled} onClick={()=>void run({scope:'book'})}>เทียบขนาดทั้งเล่ม</button></div>
      {message && <p role="status" className="text-muted">{message}</p>}
    </div>
  ):null;
  return <div ref={containerRef} className="relative text-xs">
    <button ref={triggerRef} type="button" aria-expanded={isOpen} aria-label="ขนาดข้อความ" title="ปรับขนาดข้อความเทียบต้นฉบับ" onClick={()=>setIsOpen(prev=>!prev)} className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-medium text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">ขนาดข้อความ</button>
    {popoverNode && (typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode)}
  </div>;
}
