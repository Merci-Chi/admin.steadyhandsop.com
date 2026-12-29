
import { createClient } from "npm:@supabase/supabase-js@2";
import { eligible, learningSummary, learningDetails } from "./learning-core.mjs";

// Supabase Edge Function: admin-onboarding
// Project: glonbvrcudwuzjundrii
// Actions:
// { action: "list" }
// { action: "details", userId: "uuid" }
// { action: "learning_reset", userId: "uuid", module: "onboarding" | "training", confirm: "RESET" }

// Keep JWT verification ENABLED.

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://admin.steadyhandsop.com",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });

const fail = (message: string, status: number) =>
  json({ error: message }, status);

const uuidRe =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (value: unknown) =>
  typeof value === "string" ? value : "";

type ObjectData = Record<string, unknown>;

function asObject(value: unknown): ObjectData {
  return value !== null &&
      typeof value === "object" &&
      !Array.isArray(value)
    ? value as ObjectData
    : {};
}

function timestamp(value: unknown): number {
  if (!value) return 0;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function numberOfCompletedLessons(value: unknown): number {
  if (Array.isArray(value)) {
    return new Set(
      value.filter(
        (v) => Number.isInteger(v) && v >= 0 && v < 4,
      ),
    ).size;
  }

  const count = Number(value);

  return Number.isFinite(count)
    ? Math.max(0, Math.min(4, Math.floor(count)))
    : 0;
}

function effectiveData(
  metadata: ObjectData,
  record: ObjectData | null,
) {
  const onboarding = asObject(metadata.steadyhands_onboarding);
  const training = asObject(metadata.steadyhands_training);

  const resetAt = timestamp(record?.reset_at);
  const onboardingSavedAt = timestamp(onboarding.updatedAt);

  // A reset takes precedence over older Auth metadata.
  const validOnboarding =
    resetAt > 0 && onboardingSavedAt <= resetAt
      ? {}
      : onboarding;

  const validTraining = training;

  return {
    onboarding: validOnboarding,
    training: validTraining,
  };
}

function getProgress(
  metadata: ObjectData,
  record: ObjectData | null,
) {
  const { onboarding, training } = effectiveData(metadata, record);

  const hasAuthOnboarding =
    Object.keys(onboarding).length > 0;

  const completed =
    onboarding.complete === true ||
    (!hasAuthOnboarding &&
      (record?.status === "completed" ||
        Boolean(record?.completed_at)));

  const sourceStep = hasAuthOnboarding
    ? onboarding.step
    : record?.step;

  const parsedStep =
    sourceStep === null ||
    sourceStep === undefined ||
    sourceStep === ""
      ? NaN
      : Number(sourceStep);

  const step = completed
    ? 4
    : Number.isInteger(parsedStep) &&
        parsedStep >= 0 &&
        parsedStep <= 4
      ? parsedStep
      : null;

  const answers = asObject(record?.answers);

  const trainingValue =
    training.completedLessons ??
    answers.trainingCompleted ??
    answers.training_completed ??
    answers.completedLessons;

  const trainingCompleted = numberOfCompletedLessons(trainingValue);

  const started =
    hasAuthOnboarding ||
    step !== null ||
    completed;

  const status = completed
    ? "completed"
    : started
      ? "in_progress"
      : "not_started";

  return {
    complete: completed,
    step,
    currentStep: step,
    status,
    trainingCompleted,
    trainingTotal: 4,
    trainingComplete: trainingCompleted === 4,
    onboardingUpdatedAt:
      onboarding.updatedAt ?? record?.updated_at ?? null,
    trainingUpdatedAt: training.updatedAt ?? null,
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }

  if (request.method !== "POST") {
    return fail("Method not allowed", 405);
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!url || !anonKey || !serviceKey) {
      return fail("Server configuration is incomplete", 500);
    }

    const bearer = request.headers
      .get("Authorization")
      ?.match(/^Bearer\s+(.+)$/i)?.[1];

    if (!bearer) {
      return fail("Sign in is required", 401);
    }

    const userClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: auth,
      error: authError,
    } = await userClient.auth.getUser(bearer);

    if (authError || !auth.user) {
      return fail("Session expired or invalid", 401);
    }

    const admin = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // Verify administrator access.
    const {
      data: permission,
      error: permissionError,
    } = await admin
      .from("team_permissions")
      .select("role,active")
      .eq("user_id", auth.user.id)
      .maybeSingle();

    if (permissionError) {
      console.error("Permission lookup failed:", permissionError);
      return fail("Unable to verify administrator access", 500);
    }

    if (
      permission?.role !== "ADMIN" ||
      permission.active !== true
    ) {
      return fail("Administrator access required", 403);
    }

    let body: {
      action?: unknown;
      userId?: unknown;
      module?: unknown;
      confirm?: unknown;
    };

    try {
      body = await request.json();
    } catch {
      return fail("Invalid JSON request", 400);
    }

    // Current learning page: separate actual onboarding, account setup, and training.
    if (body.action === "learning_list") {
      const {data: permissions,error: pe}=await admin.from("team_permissions")
        .select("user_id,role,active,listed,sales_enabled").order("user_id");
      if(pe)throw pe;
      const staff=(permissions||[]).filter(eligible);
      const ids=staff.map(p=>p.user_id);
      if(!ids.length)return json({users:[]});
      const profiles=new Map<string,any>(), onboardingRecords=new Map<string,any>();
      for(let i=0;i<ids.length;i+=100){
        const batch=ids.slice(i,i+100);
        const [profilesResult,recordsResult]=await Promise.all([
          admin.from("callcenter_profiles").select("user_id,display_name,email,disabled_at").in("user_id",batch),
          admin.from("sh_employee_onboarding").select("user_id,status,step,updated_at,reset_at").in("user_id",batch)
        ]);
        if(profilesResult.error)throw profilesResult.error;
        if(recordsResult.error)throw recordsResult.error;
        for(const p of profilesResult.data||[])profiles.set(p.user_id,p);
        for(const r of recordsResult.data||[])onboardingRecords.set(r.user_id,r);
      }
      const users:any[]=[];
      // Target only staff accounts; avoid scanning every customer's private Auth metadata.
      for(let i=0;i<staff.length;i+=8){
        const batch=staff.slice(i,i+8);
        const results=await Promise.all(batch.map(p=>admin.auth.admin.getUserById(p.user_id)));
        for(let j=0;j<batch.length;j++){
          const p=batch[j],profile=profiles.get(p.user_id)||{},result=results[j];
          const u=result.data?.user;
          users.push({id:p.user_id,role:p.role,active:p.active===true&&!profile.disabled_at,
            name:profile.display_name||u?.user_metadata?.display_name||u?.email||profile.email||"Unnamed associate",
            email:u?.email||profile.email||"",progress:result.error||!u?null:learningSummary(u,onboardingRecords.get(p.user_id))});
        }
      }
      return json({users});
    }
    if (body.action === "learning_details" || body.action === "learning_reset") {
      if(typeof body.userId!=="string"||!uuidRe.test(body.userId))return fail("Valid userId required",400);
      const id=body.userId;
      const {data: target,error: te}=await admin.from("team_permissions").select("user_id,role,active,listed,sales_enabled").eq("user_id",id).maybeSingle();
      if(te)throw te;
      if(!eligible(target))return fail("Listed sales associate not found",404);
      const [authResult,recordResult]=await Promise.all([
        admin.auth.admin.getUserById(id),
        admin.from("sh_employee_onboarding").select("*").eq("user_id",id).maybeSingle()
      ]);
      if(authResult.error)throw authResult.error;
      if(recordResult.error)throw recordResult.error;
      const user=authResult.data.user;
      if(!user)return fail("Associate account not found",404);
      const record=recordResult.data,metadata=asObject(user.user_metadata);
      if(body.action==="learning_details"){
        const {data: history,error: he}=await admin.from("sh_employee_onboarding_history").select("id,event_type,recorded_at").eq("user_id",id).order("recorded_at",{ascending:false}).limit(50);
        return json({...learningDetails(user,record),history:he?null:history||[]});
      }
      // Only the explicit module is reset. Account setup and agreements are not reset.
      if(body.confirm!=="RESET"||!["onboarding","training"].includes(String(body.module)))return fail("Select a module and type RESET to confirm",400);
      const module=String(body.module);
      const now=new Date().toISOString();
      const snapshot=module==="onboarding"?{record:record||null,auth_onboarding:metadata.steadyhands_onboarding??null}:{auth_training:metadata.steadyhands_training??null};
      const {error: he}=await admin.from("sh_employee_onboarding_history").insert({user_id:id,snapshot,event_type:"admin_reset_"+module,performed_by:auth.user.id});
      if(he)throw he;
      if(module==="onboarding"){
        // Preserve all separately signed agreement fields and training completion.
        const resetFields={status:"not_started",step:null,answers:{},status_selections:{},submitted_at:null,completed_at:null,reset_at:now,reset_by:auth.user.id,updated_at:now};
        const {error: resetError}=record
          ? await admin.from("sh_employee_onboarding").update(resetFields).eq("user_id",id).select("user_id").single()
          : await admin.from("sh_employee_onboarding").insert({user_id:id,...resetFields});
        if(resetError)throw resetError;
      }
      // Supabase patches this metadata key only; unrelated user preferences are unchanged.
      const key=module==="onboarding"?"steadyhands_onboarding":"steadyhands_training";
      const {error: clearError}=await admin.auth.admin.updateUserById(id,{user_metadata:{[key]:null}});
      if(clearError)return fail("History saved, but Auth progress could not be cleared. Refresh and retry.",500);
      return json({success:true,module,resetAt:now});
    }

    // -----------------------------------------
    // LIST ALL EMPLOYEES
    // -----------------------------------------

    if (body.action === "list") {
      const {
        data: records,
        error: recordsError,
      } = await admin
        .from("sh_employee_onboarding")
        .select("*");

      if (recordsError) throw recordsError;

      const {
        data: permissions,
        error: permsError,
      } = await admin
        .from("team_permissions")
        .select("user_id,role,active,listed");

      if (permsError) throw permsError;

      // Retrieve every Auth user with pagination.
      const authUsers: Array<{
        id: string;
        email?: string;
        user_metadata?: ObjectData;
      }> = [];

      for (let page = 1; page <= 100; page++) {
        const { data, error } =
          await admin.auth.admin.listUsers({
            page,
            perPage: 1000,
          });

        if (error) throw error;

        authUsers.push(...data.users);

        if (data.users.length < 1000) break;
      }

      const recordsById = new Map(
        (records || []).map((record) => [
          record.user_id,
          record,
        ]),
      );

      const permissionsById = new Map(
        (permissions || []).map((p) => [
          p.user_id,
          p,
        ]),
      );

      const users = authUsers
        .filter((user) => permissionsById.has(user.id))
        .map((user) => {
          const p = permissionsById.get(user.id)!;
          const record =
            recordsById.get(user.id) || null;

          const metadata = asObject(user.user_metadata);

          const onboarding =
            effectiveData(metadata, record).onboarding;

          const name =
            text(metadata.full_name) ||
            text(metadata.name) ||
            text(metadata.display_name) ||
            text(onboarding.name) ||
            [
              text(metadata.first_name),
              text(metadata.last_name),
            ].filter(Boolean).join(" ") ||
            user.email ||
            "Unnamed employee";

          const progress = getProgress(metadata, record);

          return {
            id: user.id,
            name,
            email: user.email || "",
            role: p.role,
            active: p.active,
            listed: p.listed,

            ...progress,

            // Basic location and work preferences.
            country: text(onboarding.country),
            region: text(onboarding.region),
            city: text(onboarding.city),
            weeklyHours:
              onboarding.weeklyHours ?? null,
            preferredRole:
              text(onboarding.role),

            // Detailed information is available
            // through the authorized "details" action.
          };
        })
        .sort((a, b) =>
          a.name.localeCompare(b.name),
        );

      return json({
        success: true,
        users,
        total: users.length,
      });
    }

    // -----------------------------------------
    // VIEW EMPLOYEE DETAILS
    // -----------------------------------------

    if (body.action === "details") {
      if (
        typeof body.userId !== "string" ||
        !uuidRe.test(body.userId)
      ) {
        return fail("Valid userId required", 400);
      }

      const id = body.userId;

      const {
        data: target,
        error: targetError,
      } = await admin
        .from("team_permissions")
        .select("user_id,role,active")
        .eq("user_id", id)
        .maybeSingle();

      if (targetError) throw targetError;

      if (!target) {
        return fail("Employee not found", 404);
      }

      const {
        data: userData,
        error: userError,
      } = await admin.auth.admin.getUserById(id);

      if (userError) throw userError;

      if (!userData.user) {
        return fail("Employee account not found", 404);
      }

      const {
        data: record,
        error: recordError,
      } = await admin
        .from("sh_employee_onboarding")
        .select("*")
        .eq("user_id", id)
        .maybeSingle();

      if (recordError) throw recordError;

      const metadata = asObject(
        userData.user.user_metadata,
      );

      const { onboarding, training } =
        effectiveData(metadata, record);

      const progress = getProgress(
        metadata,
        record,
      );

      return json({
        success: true,

        user: {
          id,
          email: userData.user.email || "",
          name:
            text(metadata.full_name) ||
            text(metadata.name) ||
            text(metadata.display_name) ||
            text(onboarding.name) ||
            userData.user.email ||
            "Unnamed employee",
          role: target.role,
          active: target.active,
        },

        progress,

        // Actual submissions from onboard.steadyhandsop.com.
        onboarding,

        // Actual video completion from training.js.
        training,

        // Existing database record, if present.
        record: record || null,

        // Convenient grouped details.
        personalInformation: {
          name: onboarding.name ?? null,
          email: onboarding.email ??
            userData.user.email ?? null,
          phone: onboarding.phone ?? null,
          dob: onboarding.dob ?? null,
          address: onboarding.address ?? null,
          city: onboarding.city ?? null,
          region: onboarding.region ?? null,
          country: onboarding.country ?? null,
          zip: onboarding.zip ?? null,
        },

        workPreferences: {
          role: onboarding.role ?? null,
          weeklyHours: onboarding.weeklyHours ?? null,
        },

        agreement: {
          read: onboarding.agreementRead ?? false,
          signature:
            onboarding.agreementSignature ?? null,
          signatureName:
            onboarding.agreementName ?? null,
          agreedAt:
            onboarding.agreementAt ?? null,
          track:
            onboarding.agreementTrack ?? null,
          role:
            onboarding.agreementRole ?? null,
        },

        paymentPreferences: {
          method:
            onboarding.paymentMethod ?? null,
          detail:
            onboarding.paymentDetail ?? null,
          consent:
            onboarding.paymentConsent ?? false,
        },
      });
    }

    // Retire the destructive legacy combined reset. Old cached pages may
    // still call it; require the new explicit single-module request instead.
    if (body.action === "reset") {
      return fail("Combined reset has been retired. Refresh Admin and choose Onboarding or Training separately.", 410);
    }

    return fail("Unknown action", 400);
  } catch (error) {
    console.error("admin-onboarding failed:", error);

    return fail(
      "Onboarding request failed; check Edge Function logs",
      500,
    );
  }
});

