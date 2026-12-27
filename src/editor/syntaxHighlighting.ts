import {HighlightStyle,defaultHighlightStyle,syntaxHighlighting} from '@codemirror/language';

// CodeMirror's built-in defaultHighlightStyle was designed for light backgrounds.
// In particular, its blue (#219), purple (#708), green (#164) and gray (#404740)
// tokens are difficult to read over the application's dark surface (#172028).
//
// Use the *published* HighlightStyle.specs API, so no extra @lezer or theme
// dependencies or regenerated lockfiles are needed. Each rule keeps its
// original tag and structural formatting, with readable color in dark mode.
// Unrecognized upstream colors fall back to legible document text.
const darkTokenColors:Readonly<Record<string,string>>=Object.freeze({
 '#404740':'#c3cdd6', // metadata / Markdown punctuation
 '#708':'#debfff',    // keywords
 '#219':'#aed7ff',    // URLs, atoms and labels
 '#164':'#a4ecc4',    // literal / inserted content
 '#a11':'#ffb5b5',    // strings / deleted content
 '#e40':'#ffcc9b',    // escapes and regular expressions
 '#00f':'#a9ceff',    // variable definitions
 '#30a':'#d3baff',   // local variable names
 '#085':'#8ce6d2',   // type and namespace names
 '#167':'#bbd9ff',   // class names
 '#256':'#d6c3ff',   // macros and special variables
 '#00c':'#a9c9ff',   // property definitions
 '#940':'#e8c89f',   // comments
 '#f00':'#ffafb7'    // invalid tokens
});

const lightSyntax=HighlightStyle.define(defaultHighlightStyle.specs,{themeType:'light'});
const darkSyntax=HighlightStyle.define(defaultHighlightStyle.specs.map(rule=>{
 const color=typeof rule.color==='string'?darkTokenColors[rule.color.toLowerCase()]||'#e1e8ee':null;
 if(color)return {...rule,color};
 // Some structure tags have no foreground color in the default highlighter.
 // Preserve bold/italic/underline while making those tokens identifiable.
 if(rule.fontWeight==='bold'&&rule.textDecoration==='underline')return {...rule,color:'#b5dcff'};
 if(rule.fontWeight==='bold')return {...rule,color:'#f9d7a9'};
 if(rule.fontStyle==='italic')return {...rule,color:'#e0c8ff'};
 if(rule.textDecoration==='underline')return {...rule,color:'#aed7ff'};
 if(rule.textDecoration==='line-through')return {...rule,color:'#c8d2db'};
 return rule;
}),{themeType:'dark'});

// EditorView.theme(...,{dark}) already tracks explicit Light/Dark/Follow System
// via the editor's existing configuration compartment. Light and dark syntax
// styles therefore switch without remounting CodeMirror or resetting history.
export const markdownSyntaxHighlighting=[
 syntaxHighlighting(lightSyntax),
 syntaxHighlighting(darkSyntax)
];
