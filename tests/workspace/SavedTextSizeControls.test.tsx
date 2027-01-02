import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {SavedTextSizeControls} from '@/components/workspace/SavedTextSizeControls';
import {computeAnchoredPortalPosition} from '@/lib/workspace/portalMenuPosition';

test('actual controls select explicit point and invoke point/page/book plus explicit Return Auto',async()=>{
  const resize=vi.fn().mockResolvedValue(1);
  render(<SavedTextSizeControls pageUrl="original" points={[{t:'หนึ่ง'},{t:'สอง'}]} busy={false} onResize={resize}/>);
  fireEvent.click(screen.getByRole('button',{name:'ขนาดข้อความ'}));
  fireEvent.change(screen.getByLabelText('เลือกจุดปรับขนาด'),{target:{value:'1'}});
  fireEvent.click(screen.getByRole('button',{name:'เทียบขนาดจุดที่เลือก'}));
  await waitFor(()=>expect(resize).toHaveBeenLastCalledWith({scope:'point',pageUrl:'original',pointIndex:1}));
  fireEvent.click(screen.getByRole('button',{name:'กลับเป็น Auto จุดที่เลือก'}));
  await waitFor(()=>expect(resize).toHaveBeenLastCalledWith({scope:'point',pageUrl:'original',pointIndex:1,returnToAuto:true}));
  fireEvent.click(screen.getByRole('button',{name:'เทียบขนาดหน้านี้'}));
  await waitFor(()=>expect(resize).toHaveBeenLastCalledWith({scope:'page',pageUrl:'original'}));
  fireEvent.click(screen.getByRole('button',{name:'เทียบขนาดทั้งเล่ม'}));
  await waitFor(()=>expect(resize).toHaveBeenLastCalledWith({scope:'book'}));
});

test('point actions require explicit selection and busy disables all resizing',()=>{
  render(<SavedTextSizeControls pageUrl="original" points={[{t:'หนึ่ง'},{original_text:'Original Japanese'}]} busy={true} onResize={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'ขนาดข้อความ'}));
  expect(screen.getByRole('button',{name:'กลับเป็น Auto จุดที่เลือก'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'เทียบขนาดทั้งเล่ม'})).toBeDisabled();
  expect(screen.getByText(/#2 Original Japanese/)).toBeInTheDocument();
});

test('opening popover focuses select and Escape unmounts popover and restores trigger focus',()=>{
  render(<SavedTextSizeControls pageUrl="original" points={[{t:'หนึ่ง'}]} busy={false} onResize={vi.fn().mockResolvedValue(0)}/>);
  const trigger=screen.getByRole('button',{name:'ขนาดข้อความ'});
  trigger.focus();
  fireEvent.click(trigger);
  const select=screen.getByLabelText('เลือกจุดปรับขนาด');
  expect(document.activeElement).toBe(select);
  fireEvent.keyDown(document,{key:'Escape'});
  expect(screen.queryByLabelText('เลือกจุดปรับขนาด')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('computeAnchoredPortalPosition clamps right so left edge stays at least 8px inside viewport',()=>{
  const pos=computeAnchoredPortalPosition({bottom:40,right:200,width:100,height:32},768,900,320);
  expect(pos.right).toBe(440);
  expect(768-pos.right-320).toBe(8);
  expect(pos.top).toBe(46);
  const narrow=computeAnchoredPortalPosition({bottom:40,right:100,width:80,height:32},300,600,320);
  expect(narrow.right).toBe(8);
});
