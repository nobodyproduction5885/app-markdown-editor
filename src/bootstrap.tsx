import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import type {Bridge} from './document/types';
class ErrorBoundary extends React.Component<{children:React.ReactNode},{error:boolean}>{
 state={error:false};static getDerivedStateFromError(){return {error:true};}
 render(){return this.state.error?<main className="fatal"><h1>The interface could not continue.</h1><p>Your original file was not automatically overwritten. Reload the application and check local recovery copies.</p><button onClick={()=>location.reload()}>Reload</button></main>:this.props.children;}
}
export function mountApp(bridge:Bridge):void {
 createRoot(document.getElementById('root')!).render(<ErrorBoundary><App bridge={bridge}/></ErrorBoundary>);
}
