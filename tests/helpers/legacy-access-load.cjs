const original=require('./weekly-load.cjs');
const legacy=require('./legacy-trial.cjs');
module.exports={load:(file,mocks={},cache)=>original.load(file,{...legacy,...mocks},cache)};
