/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupViewModel.kt
 * @description State-machine ViewModel driving the QR-based device onboarding flow
 * @module student/ui/onboarding
 */
package com.pawseapp.student.ui.onboarding

import android.content.Context
import android.telephony.TelephonyManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.pawseapp.student.data.model.QROnboardingData
import com.pawseapp.student.data.model.ReconnectUser
import com.pawseapp.student.data.repository.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Represents each discrete step in the device onboarding wizard.
 */
enum class SetupStep {
    WELCOME_BACK,
    NO_SIM_DETECTED,
    QR_OR_MANUAL,
    QR_SCANNER,
    DETERRENT_INFO,
    PERM_NOTIFICATIONS,
    PERM_NOTIFICATION_LISTENER,
    PERM_ACCESSIBILITY,
    PERM_OVERLAY,
    PERM_BATTERY_OPT,
    PERM_LOCATION,
    SETUP_COMPLETE
}

/**
 * Immutable UI state for the onboarding setup flow.
 *
 * @property currentStep The active step in the setup wizard
 * @property error User-facing error message, or null if no error
 * @property scannedFirstName First name extracted from QR scan, used for Goldie's greeting animation
 * @property pendingQrData Stored QR data pending auto-verification after greeting animation
 */
data class SetupUiState(
    val currentStep: SetupStep = SetupStep.QR_OR_MANUAL,
    val error: String? = null,
    val scannedFirstName: String? = null,
    val pendingQrData: QROnboardingData? = null
)

/**
 * ViewModel managing the QR-based onboarding state machine.
 *
 * Drives navigation between setup steps (QR scan, verification, device registration,
 * permissions) and communicates with [AuthRepository] for server-side operations.
 *
 * Persists [currentStep] via [SavedStateHandle] so the onboarding position
 * survives process death (e.g. when Android kills the Activity while the
 * user is in system Settings granting permissions).
 *
 * @property authRepository Repository handling auth and onboarding API calls
 */
@HiltViewModel
class SetupViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val savedStateHandle: SavedStateHandle
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        SetupUiState(
            currentStep = savedStateHandle.get<String>("currentStep")
                ?.let { name -> SetupStep.entries.find { it.name == name } }
                ?: SetupStep.QR_OR_MANUAL
        )
    )
    val uiState: StateFlow<SetupUiState> = _uiState.asStateFlow()

    /** Persist current step so it survives process death. */
    private fun updateState(newState: SetupUiState) {
        _uiState.value = newState
        savedStateHandle["currentStep"] = newState.currentStep.name
    }

    /** Reconnected user profile, set when device reconnection succeeds. */
    var reconnectedUser by mutableStateOf<ReconnectUser?>(null)
        private set

    /** Whether the device had an active SIM at enrollment. Set to false if user continues without one. */
    private var detectedCellularPlan: Boolean = true

    /**
     * Called when the device reconnection check succeeds.
     * Stores the reconnected user and navigates to the WELCOME_BACK step.
     *
     * @param user The student profile from the reconnection response.
     */
    fun handleReconnectSuccess(user: ReconnectUser) {
        reconnectedUser = user
        updateState(_uiState.value.copy(currentStep = SetupStep.WELCOME_BACK))
    }

    /** Advances from WELCOME_BACK to the deterrent info step. */
    fun proceedFromWelcomeBack() {
        updateState(_uiState.value.copy(currentStep = SetupStep.DETERRENT_INFO))
    }

    /** Advances from DETERRENT_INFO to the first permission step. */
    fun proceedFromDeterrent() {
        updateState(_uiState.value.copy(currentStep = SetupStep.PERM_NOTIFICATIONS))
    }

    /**
     * Attempts device reconnection using ANDROID_ID on initial launch.
     * If the device was previously enrolled, transitions to [SetupStep.WELCOME_BACK].
     * Called once from SetupScreen's LaunchedEffect before the user interacts.
     *
     * @param context Android context needed to resolve the device's ANDROID_ID.
     */
    fun checkReconnect(context: Context) {
        if (authRepository.isLoggedIn()) return
        viewModelScope.launch {
            val result = authRepository.attemptReconnect(context)
            if (result != null) {
                handleReconnectSuccess(result.user)
            }
        }
    }

    /** Transitions to the QR scanner step. */
    fun selectQrPath() {
        updateState(_uiState.value.copy(currentStep = SetupStep.QR_SCANNER, error = null))
    }

    /**
     * Processes a scanned QR code value.
     *
     * Attempts to parse the raw string as a Pawse onboarding URL or JSON payload.
     * On success, stores the data and returns to the welcome screen for greeting animation.
     *
     * @param rawValue The raw string decoded from the QR code
     */
    fun onQrScanned(rawValue: String) {
        // Try URL format first (https://www.pawseapp.com/onboard?data=<base64>),
        // then raw base64 fallback
        val data = QROnboardingData.extractFromUrl(rawValue)
            ?: QROnboardingData.decode(rawValue)

        if (data != null) {
            // Store QR data and go back to welcome screen for greeting animation
            updateState(_uiState.value.copy(
                scannedFirstName = data.student.firstName,
                pendingQrData = data,
                currentStep = SetupStep.QR_OR_MANUAL,
                error = null
            ))
        } else {
            updateState(_uiState.value.copy(error = "Invalid QR code. Please scan the code from your teacher."))
        }
    }

    /**
     * Checks if the device has an active SIM card with a carrier.
     * No special permission is required for [TelephonyManager.getSimState].
     *
     * @param context Android context used to access the telephony system service
     * @return true if a SIM is present and in the READY state, false otherwise
     */
    fun hasActiveSim(context: Context): Boolean {
        val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
        return tm.simState == TelephonyManager.SIM_STATE_READY
    }

    /**
     * Called after the Goldie greeting animation completes.
     * Checks for an active SIM before proceeding; redirects to [SetupStep.NO_SIM_DETECTED]
     * if no cellular plan is detected.
     *
     * @param context Android context required for the SIM state check
     */
    fun proceedWithQrVerification(context: Context) {
        if (!hasActiveSim(context)) {
            updateState(_uiState.value.copy(currentStep = SetupStep.NO_SIM_DETECTED))
            return
        }
        val data = _uiState.value.pendingQrData ?: return
        updateState(_uiState.value.copy(error = null))
        viewModelScope.launch {
            verifyAndAutoRegister(data.schoolId, data.student.onboardingCode, data.student.studentId)
        }
    }

    /**
     * Transitions back to [SetupStep.QR_OR_MANUAL] after the user confirms a SIM is now active.
     * Called from the retry button on the NO_SIM_DETECTED screen after a SIM check passes.
     */
    fun retryAfterSimDetected() {
        updateState(_uiState.value.copy(currentStep = SetupStep.QR_OR_MANUAL))
    }

    /**
     * Called when the student acknowledges the no-SIM warning and chooses to continue.
     * Sets [detectedCellularPlan] to false (reported to backend) and resumes verification.
     *
     * @param context Android context required for the verification flow
     */
    fun continueWithoutCellularPlan(context: Context) {
        detectedCellularPlan = false
        val data = _uiState.value.pendingQrData ?: return
        updateState(_uiState.value.copy(error = null))
        viewModelScope.launch {
            verifyAndAutoRegister(data.schoolId, data.student.onboardingCode, data.student.studentId)
        }
    }

    /**
     * Verifies and automatically registers the device in one step.
     * Used for the QR code path where Goldie's greeting replaces manual confirmation.
     */
    private suspend fun verifyAndAutoRegister(schoolId: String, code: String, studentId: String?) {
        authRepository.verifyOnboarding(schoolId, code, studentId)
            .onSuccess { data ->
                authRepository.registerDevice(data.userId, data.onboardingSessionToken, detectedCellularPlan)
                    .onSuccess {
                        updateState(_uiState.value.copy(
                            currentStep = SetupStep.DETERRENT_INFO,
                            scannedFirstName = null,
                            pendingQrData = null
                        ))
                    }
                    .onFailure { e ->
                        updateState(_uiState.value.copy(
                            error = e.message ?: "Registration failed",
                            currentStep = SetupStep.QR_OR_MANUAL,
                            scannedFirstName = null,
                            pendingQrData = null
                        ))
                    }
            }
            .onFailure { e ->
                updateState(_uiState.value.copy(
                    error = e.message ?: "Verification failed",
                    currentStep = SetupStep.QR_OR_MANUAL,
                    scannedFirstName = null,
                    pendingQrData = null
                ))
            }
    }

    /**
     * Marks setup as complete and invokes the completion callback.
     *
     * @param onComplete Callback to navigate away from the onboarding flow
     */
    fun completeSetup(onComplete: () -> Unit) {
        viewModelScope.launch {
            authRepository.markSetupComplete()
            onComplete()
        }
    }

    /** Chains through the permission screens in order, then to SETUP_COMPLETE. */
    fun advanceFromPermission() {
        val next = when (_uiState.value.currentStep) {
            SetupStep.PERM_NOTIFICATIONS -> SetupStep.PERM_NOTIFICATION_LISTENER
            SetupStep.PERM_NOTIFICATION_LISTENER -> SetupStep.PERM_ACCESSIBILITY
            SetupStep.PERM_ACCESSIBILITY -> SetupStep.PERM_OVERLAY
            SetupStep.PERM_OVERLAY -> SetupStep.PERM_BATTERY_OPT
            SetupStep.PERM_BATTERY_OPT -> SetupStep.PERM_LOCATION
            SetupStep.PERM_LOCATION -> SetupStep.SETUP_COMPLETE
            else -> return
        }
        updateState(_uiState.value.copy(currentStep = next))
    }

    /** Navigates to the previous step in the setup wizard, if applicable. */
    fun goBack() {
        val previousStep = when (_uiState.value.currentStep) {
            SetupStep.QR_SCANNER -> SetupStep.QR_OR_MANUAL
            else -> return
        }
        updateState(_uiState.value.copy(currentStep = previousStep, error = null))
    }
}
