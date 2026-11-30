// Generated from planning/examples.json.
import React from 'react';
import {SignalBlock} from '@bloxwap/hig/react/blocks';
import {Text,Stack} from '@bloxwap/hig/react/surface';
const components={Stack,Text,SignalBlock};
export function Example({name,state='default'}:{name:string;state?:string;previewDialog?:typeof import('@bloxwap/hig/react/overlay').Dialog}){const C=components;
function preview(){switch(name){case "SignalBlock":return state==="converging"?<C.SignalBlock state={0b01} signals={[true,true,false]} label='Long, signals 1 and 2 active'/>:state==="short"?<C.SignalBlock state={0b10} signals={[true,true,true]} label='Short, all 3 signals active'/>:state==="exit"?<C.SignalBlock state={0b11} signals={[false,false,false]} label='Exit the open position'/>:state==="no-position"?<C.SignalBlock state={0b00} signals={[false,false,false]} label='No open position, no trade'/>:<C.SignalBlock state={0b01} signals={[true,true,true]} label='Long, all 3 signals active'/>;
default:return <C.Text>Platform example unavailable.</C.Text>;}}return <C.Stack>{preview()}</C.Stack>;}
