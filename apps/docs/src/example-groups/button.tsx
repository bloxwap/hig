// Generated from planning/examples.json.
import React,{useState} from 'react';
import {CheckIcon} from '@bloxwap/hig/react/brand';
import {Button,IconButton,Link} from '@bloxwap/hig/react/button';
import {Text,Stack} from '@bloxwap/hig/react/surface';
const components={Stack,Text,Button,IconButton,CheckIcon,Link};
export function Example({name,state='default'}:{name:string;state?:string;previewDialog?:typeof import('@bloxwap/hig/react/overlay').Dialog}){const C=components;const [message,setMessage]=useState('');
const busy=state==='busy';
const disabled=state==='disabled';
function preview(){switch(name){case "Button":return <C.Button onClick={()=>setMessage('Ready for review')} busy={busy} disabled={disabled}>Review order</C.Button>;
case "IconButton":return <C.IconButton onClick={()=>setMessage('Selection confirmed')} label='Confirm selection' busy={busy} disabled={disabled}><C.CheckIcon/></C.IconButton>;
case "Link":return <C.Link href='https://github.com/bloxwap/hig'>Read HIG guidelines</C.Link>;
default:return <C.Text>Platform example unavailable.</C.Text>;}}return <C.Stack>{preview()}{message&&<C.Text>{message}</C.Text>}</C.Stack>;}
