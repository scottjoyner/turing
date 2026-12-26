// Reproducible test-only compiler selection. C remains the default.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export function buildPortable(wasm,native){
  const rustc=process.env.PORTABLE_RUSTC,clang=process.env.CLANG||'clang';
  const build=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:30000});assert.equal(r.status,0,r.stderr||String(r.error));};
  if(rustc){
    assert.ok(!process.env.PORTABLE_SANITIZE,'PORTABLE_SANITIZE applies only to C');
    const src=fileURLToPath(new URL('./portable-rust.rs',import.meta.url));
    build(rustc,['--edition=2024','--crate-type=cdylib','--target','wasm32-unknown-unknown','-D','warnings','-C','panic=abort','-C','opt-level=s','-C','lto=fat','-C','codegen-units=1','-C','strip=symbols','-C','link-arg=-zstack-size=65536','-C','link-arg=--initial-memory=131072','-C','link-arg=--max-memory=131072',src,'-o',wasm]);
    if(native)build(rustc,['--edition=2024','-D','warnings','-O',src,'-o',native]);
  }else{
    const src=fileURLToPath(new URL('./portable.c',import.meta.url)),flags=['-std=c11','-O2','-Wall','-Wextra','-Werror'];
    build(clang,[...flags,'--target=wasm32','-ffreestanding','-fno-builtin','-nostdlib','-Wl,--no-entry','-Wl,--export=reach','-Wl,--export=input_ptr','-Wl,--export=output_ptr','-Wl,--export=input_cap','-Wl,--export-memory','-Wl,--initial-memory=131072','-Wl,--max-memory=131072',src,'-o',wasm]);
    if(native)build(clang,[...flags,...(process.env.PORTABLE_SANITIZE?['-fsanitize=address,undefined','-fno-sanitize-recover=all']:[]),'-DPORTABLE_NATIVE',src,'-o',native]);
  }
}
