import test from 'node:test';
import assert from 'node:assert/strict';
import {createTouchControls} from '../touch-controls.js';

function setup(){
 const listeners={};
 const root={addEventListener(type,fn){listeners[type]=fn;},querySelectorAll(){return buttons;}};
 const steering={},pedals={};
 const buttons=['ArrowLeft','ArrowRight','Space','ArrowDown','ArrowUp'].map((key,i)=>{
  const button={
   dataset:{key},parentElement:i<2?steering:pedals,
   classList:{toggle(_,pressed){button.pressed=pressed;}},
   getBoundingClientRect:()=>({left:52*i,right:52*(i+1),top:0,bottom:52}),
   setPointerCapture(){},addEventListener(type,fn){button[type]=fn;}
  };
  return button;
 });
 const pad=createTouchControls(root);
 const down=(i,pointerId)=>buttons[i].pointerdown({pointerId,preventDefault(){}});
 const end=(pointerId,type='pointerup')=>listeners[type]({type,pointerId});
 const move=(pointerId,x,y=20)=>listeners.pointermove({pointerId,clientX:x,clientY:y});
 return {pad,buttons,down,end,move};
}

test('independent fingers slide between steering and pedal buttons',()=>{
 const {pad,buttons,down,move,end}=setup();
 down(0,1);down(4,2);pad.sampled();
 move(1,80);move(2,180);
 assert.ok(pad.has('ArrowRight')&&pad.has('ArrowDown'));
 assert.ok(!pad.has('ArrowLeft')&&!pad.has('ArrowUp'));
 assert.deepEqual(buttons.map(b=>b.pressed),[false,true,false,true,false]);
 move(1,150);assert.ok(!pad.has('ArrowRight')&&!pad.has('Space'));
 move(1,20);assert.ok(pad.has('ArrowLeft'));
 pad.sampled();end(1);assert.ok(pad.has('ArrowDown')&&!pad.hasTaps);
});

test('overlapping touches release only their own control',()=>{
 const {pad,down,end}=setup();
 down(0,1);down(0,2);end(1);assert.ok(pad.has('ArrowLeft'));
 down(1,3);assert.ok(pad.has('ArrowRight')&&!pad.has('ArrowLeft'));
 end(3);assert.ok(pad.has('ArrowLeft')&&!pad.hasTaps);
 pad.sampled();end(2);assert.ok(!pad.has('ArrowLeft')&&!pad.hasTaps);
});

test('a short tap is dispatched once to the simulation',()=>{
 const {pad,down,end}=setup();
 down(0,4);end(4);end(4,'lostpointercapture');
 assert.ok(!pad.has('ArrowLeft')&&pad.has('ArrowLeft',true));
 pad.sampled();assert.ok(!pad.has('ArrowLeft',true));
 down(0,5);end(5);down(1,6);
 assert.ok(!pad.hasTaps&&pad.has('ArrowRight'));
});

test('cancellation, capture loss and clear do not replay input',()=>{
 const {pad,down,end,buttons}=setup();
 down(4,2);down(2,1);end(1,'pointercancel');end(2,'lostpointercapture');
 assert.ok(!pad.hasTaps&&!pad.has('Space')&&!pad.has('ArrowUp'));
 down(0,3);end(3);down(4,2);pad.clear();end(2);
 assert.ok(!pad.hasTaps&&buttons.every(b=>!b.pressed));
});

test('thumb can drift vertically and cross the steering divider without dropping gas',()=>{
 const {pad,down,end,move,buttons}=setup();
 buttons[0].setPointerCapture=()=>{throw new Error('capture already ended');};
 down(4,1);down(0,2);pad.sampled();
 move(2,54,-16);
 assert.ok(pad.has('ArrowLeft')&&pad.has('ArrowUp'));
 move(2,74,-16);
 assert.ok(pad.has('ArrowRight')&&pad.has('ArrowUp'));
 move(2,50,20);
 assert.ok(pad.has('ArrowRight'));
 move(2,74,-60);
 assert.ok(!pad.has('ArrowRight')&&pad.has('ArrowUp'));
 move(2,20,20);end(2,'pointercancel');
 assert.ok(pad.has('ArrowUp')&&!pad.has('ArrowLeft')&&!pad.hasTaps);
});
