'use strict';
const path=require('node:path');
const fs=require('node:fs');
const SMILEY_FILE_ALIASES=Object.freeze({'smiley-125.png':'smiley-125.gif','smiley-190.jpeg':'smiley-190.jpg','smiley-230.jpeg':'smiley-230.jpg','smiley-218.jpeg':'smiley-218.jpg','smiley-236.jpeg':'smiley-236.jpg'});
const LEGACY_CLASSIC_SMILEY_PATH=/^\/classic-smileys(?:-[^/]+)?\/([^/]+)$/;
function listBuiltinAssets(directory,pattern,logger=console,fsImpl=fs){try{return fsImpl.readdirSync(directory).filter(file=>pattern.test(file)).sort();}catch(error){logger.error('Could not list built-in assets in '+directory+':',error.message);return[];}}
function createStaticAssetRoutes({app,staticMiddleware,root,uploadDir,version,fsImpl=fs,logger=console}){
 if(!app||typeof app.use!=='function'||typeof app.get!=='function')throw new TypeError('An Express-compatible app is required');
 if(typeof staticMiddleware!=='function')throw new TypeError('Express static middleware factory is required');
 const assetDirs={smileys:path.join(root,'public','smileys'),gifts:path.join(root,'public','gifts'),vipGifts:path.join(root,'public','vip-gifts')};
 const smileyFiles=listBuiltinAssets(assetDirs.smileys,/^smiley-\d+\.(?:gif|png|jpe?g|webp)$/i,logger,fsImpl);
 const giftFiles=listBuiltinAssets(assetDirs.gifts,/^[a-z0-9_-]+\.(?:gif|png|jpe?g|webp)$/i,logger,fsImpl);
 const vipGiftFiles=listBuiltinAssets(assetDirs.vipGifts,/^vip-[a-z0-9_-]+\.gif$/i,logger,fsImpl);
 const assetRevision=String(version||'1');
 const smileys=Object.fromEntries(smileyFiles.map(file=>[file,'/smileys/'+file+'?v='+encodeURIComponent(assetRevision)]));
 const smileyFileSet=new Set(smileyFiles);
 app.use('/uploads',staticMiddleware(uploadDir,{maxAge:'7d'}));
 app.use('/smileys',staticMiddleware(assetDirs.smileys,{maxAge:0,fallthrough:true}));
 for(const [url,directory] of Object.entries(assetDirs)){if(url==='smileys')continue;const mount=url==='vipGifts'?'/vip-gifts':'/'+url;app.use(mount,staticMiddleware(directory,{maxAge:'1y',immutable:true,fallthrough:true}));}
 app.get(LEGACY_CLASSIC_SMILEY_PATH,(req,res,next)=>{const file=String(req.params[0]||''),target=SMILEY_FILE_ALIASES[file]||file;if(!smileyFileSet.has(target))return next();return res.set('Cache-Control','no-store').redirect(302,'/smileys/'+encodeURIComponent(target));});
 app.get('/smileys/:file',(req,res)=>{const target=SMILEY_FILE_ALIASES[String(req.params.file||'')];if(target)return res.set('Cache-Control','no-store').redirect(302,'/smileys/'+target);return res.sendStatus(404);});
 return{assetDirs,smileyFiles,giftFiles,vipGiftFiles,assetRevision,smileys,smileyFileAliases:SMILEY_FILE_ALIASES,smileyFileSet,legacyClassicSmileyPath:LEGACY_CLASSIC_SMILEY_PATH};
}
module.exports={createStaticAssetRoutes,listBuiltinAssets,SMILEY_FILE_ALIASES,LEGACY_CLASSIC_SMILEY_PATH};
