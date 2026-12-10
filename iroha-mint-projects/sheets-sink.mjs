// Only a server-side deployment provides getAccessToken. Never pass Google credentials to the browser.
export function sheetsSink({spreadsheetId,sheetId=0,getAccessToken,fetchImpl=fetch}) {
  if(!/^[A-Za-z0-9_-]{10,150}$/.test(spreadsheetId)||!Number.isSafeInteger(sheetId)||sheetId<0) throw Error('Invalid dedicated sheet');
  return async (rows,at)=>{
    const token=await getAccessToken();
    if(typeof token!=='string'||!token) throw Error('No Google service identity');
    const cells=row=>({values:row.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))});
    const requests=[
      {updateCells:{range:{sheetId,startRowIndex:0,endRowIndex:501,startColumnIndex:0,endColumnIndex:9},rows:rows.map(cells),fields:'userEnteredValue'}},
      {updateCells:{start:{sheetId,rowIndex:0,columnIndex:10},rows:[cells(['最終同期（UTC）']),cells([new Date(at).toISOString()])],fields:'userEnteredValue'}}
    ];
    const res=await fetchImpl('https://sheets.googleapis.com/v4/spreadsheets/'+spreadsheetId+':batchUpdate',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({requests}),signal:AbortSignal.timeout(10000)});
    if(!res.ok) throw Error('Sheets update failed');
  };
}
