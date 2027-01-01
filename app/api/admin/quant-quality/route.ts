import { NextResponse } from "next/server";
import { isQuantAdminAuthorized, readQuantRejectedEntries } from "../../../../lib/quantQualityLogger";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request:Request){
 const expected=process.env.QUANT_ADMIN_SECRET||process.env.ADMIN_SECRET||"";
 if(!expected)return NextResponse.json({error:"Admin endpoint is not configured."},{status:503});
 const bearer=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"")||"";
 const supplied=request.headers.get("x-admin-secret")||bearer;
 if(!isQuantAdminAuthorized(supplied,expected))return NextResponse.json({error:"Unauthorized."},{status:401});
 try{const requested=Number(new URL(request.url).searchParams.get("limit")||100);const limit=Number.isFinite(requested)?Math.max(1,Math.min(1000,Math.floor(requested))):100;const entries=await readQuantRejectedEntries(limit);return NextResponse.json({ok:true,count:entries.length,entries});}
 catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not read quality log."},{status:503});}
}
